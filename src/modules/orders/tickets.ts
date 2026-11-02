import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible } from "@/modules/tenancy";
import { stations } from "@/modules/stations/schema";
import { tables } from "@/modules/tables/schema";
import { orderEstimateMinutes } from "./prep-estimate";
import { orderLines, orders, preparationTickets, ticketItems, ticketStatusHistory, type OrderStatus, type TicketStatus } from "./schema";
import { transitionOrder } from "./transition";

/**
 * Allowed ticket transitions (Tech_5.3.3):
 * queued -> accepted -> preparing -> ready
 * plus cancelled from any state.
 */
export const ALLOWED_TICKET_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  queued: ["accepted", "preparing", "ready", "cancelled"],
  accepted: ["preparing", "ready", "cancelled"],
  preparing: ["ready", "cancelled"],
  // Ready back to preparing is a recall, which needs a reason and has its own service (issue #79).
  ready: ["preparing", "cancelled"],
  cancelled: [],
};

export type OrderLineInput = {
  id: string;
  stationKey: string;
  itemName: string;
  variantName: string;
  dietaryMark: string;
  quantity: number;
  modifiers?: { id: string; name: string; pricePaise: number }[];
  note?: string | null;
};

export type PreparationTicketView = {
  id: string;
  orderId: string;
  orderNumber: number;
  tableId: string;
  tableLabel: string;
  stationId: string | null;
  stationName: string;
  stationKey: string;
  status: TicketStatus;
  items: {
    id: string;
    itemName: string;
    variantName: string;
    dietaryMark: string;
    quantity: number;
    modifiers: { id: string; name: string; pricePaise: number }[];
    note: string | null;
    /** The dish's usual preparation minutes when it was ordered, or null (issue #78). */
    prepMinutes: number | null;
  }[];
  /** The longest dish on the ticket, or null when none has a time. The kitchen marks the ticket Late once it is past this (issue #78). */
  estimateMinutes: number | null;
  siblingTickets: {
    stationKey: string;
    stationName: string;
    status: TicketStatus;
  }[];
  orderStatus: OrderStatus;
  isTest: boolean;
  acceptedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  /** Set while a ticket the kitchen took back is being made again (issue #79). */
  recalledAt: string | null;
  recallReason: string | null;
  createdAt: string;
};

/**
 * Creates tickets for an order grouped by station key (Tech_5.3.1, Tech_5.3.2).
 * Maps stationKey to the outlet's station, falls back to the default station,
 * or marks stationId null if unrouted (for manager exception queue).
 */
export async function createTicketsForOrder(
  tx: Tx,
  order: {
    id: string;
    organizationId: string;
    branchId: string;
    orderNumber: number;
    tableId: string;
    isTest: boolean;
  },
  lines: OrderLineInput[],
): Promise<string[]> {
  const branchStations = await tx
    .select()
    .from(stations)
    .where(eq(stations.branchId, order.branchId));

  const defaultStation = branchStations.find((s) => s.isDefault);
  const byKey = new Map(branchStations.map((s) => [s.key, s]));

  // Group lines by stationKey
  const groups = new Map<string, OrderLineInput[]>();
  for (const line of lines) {
    const list = groups.get(line.stationKey) ?? [];
    list.push(line);
    groups.set(line.stationKey, list);
  }

  const now = new Date();
  const createdTicketIds: string[] = [];

  for (const [stationKey, groupLines] of groups.entries()) {
    const matchedStation = byKey.get(stationKey) ?? defaultStation;
    const stationId = matchedStation?.id ?? null;

    // Safe repeat / idempotency: check if ticket already exists
    const existing = await tx
      .select({ id: preparationTickets.id })
      .from(preparationTickets)
      .where(
        and(
          eq(preparationTickets.orderId, order.id),
          stationId
            ? eq(preparationTickets.stationId, stationId)
            : eq(preparationTickets.stationKey, stationKey),
        ),
      )
      .limit(1);

    let ticketId: string;

    if (existing.length > 0 && existing[0]) {
      ticketId = existing[0].id;
    } else {
      const [ticket] = await tx
        .insert(preparationTickets)
        .values({
          organizationId: order.organizationId,
          branchId: order.branchId,
          orderId: order.id,
          stationId,
          stationKey,
          status: "queued",
          orderNumber: order.orderNumber,
          tableId: order.tableId,
          isTest: order.isTest,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: preparationTickets.id });

      if (!ticket) throw new Error("Ticket insert failed");
      ticketId = ticket.id;

      await tx.insert(ticketStatusHistory).values({
        organizationId: order.organizationId,
        branchId: order.branchId,
        ticketId,
        fromStatus: null,
        toStatus: "queued",
        actorType: "system",
        actorId: "routing",
        occurredAt: now,
      });

      await emitEvent(tx, {
        organizationId: order.organizationId,
        branchId: order.branchId,
        type: "ticket.created",
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload: {
          ticketId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          stationId,
          stationKey,
          tableId: order.tableId,
          isTest: order.isTest,
        },
      });
    }

    createdTicketIds.push(ticketId);

    // Insert ticket items if not already present
    for (const line of groupLines) {
      await tx
        .insert(ticketItems)
        .values({
          organizationId: order.organizationId,
          branchId: order.branchId,
          ticketId,
          orderLineId: line.id,
          itemName: line.itemName,
          variantName: line.variantName,
          dietaryMark: line.dietaryMark,
          stationKey: line.stationKey,
          quantity: line.quantity,
          modifiers: line.modifiers ?? [],
          note: line.note ?? null,
        })
        .onConflictDoNothing();
    }
  }

  return createdTicketIds;
}

/**
 * Moves a preparation ticket through its states (Tech_5.3.3).
 * When tickets transition, synchronizes the parent order's status:
 * - If any ticket reaches `preparing`, the order reaches `in_preparation`.
 * - When all non-cancelled tickets are `ready`, the order reaches `ready`.
 * - If all tickets are cancelled, the order is cancelled.
 */
export const transitionTicket = defineService(
  "tickets.transitionTicket",
  async (
    ctx: TenantContext,
    ticketId: string,
    toStatus: TicketStatus,
    reason?: string,
  ): Promise<{ ticketId: string; status: TicketStatus; orderStatus: OrderStatus }> => {
    return forTenant(ctx, async (tx) => {
      const [ticket] = await tx
        .select()
        .from(preparationTickets)
        .where(eq(preparationTickets.id, ticketId))
        .for("update")
        .limit(1);

      if (!ticket) throw AppError.notFound("Ticket not found");

      // Verify permission & station scope (Tech_5.3.4)
      if (
        !can(ctx, "tickets.update", {
          branchId: ticket.branchId,
          stationId: ticket.stationId ?? undefined,
        })
      ) {
        throw AppError.forbidden("You do not have permission to update tickets for this counter.");
      }

      const currentStatus = ticket.status as TicketStatus;
      if (currentStatus === toStatus) {
        // Idempotent
        const [ord] = await tx
          .select({ status: orders.status })
          .from(orders)
          .where(eq(orders.id, ticket.orderId))
          .limit(1);
        return { ticketId, status: currentStatus, orderStatus: (ord?.status ?? "confirmed") as OrderStatus };
      }

      const allowed = ALLOWED_TICKET_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes(toStatus)) {
        throw AppError.rule(`Cannot transition ticket from ${currentStatus} to ${toStatus}.`);
      }
      if (currentStatus === "ready" && toStatus === "preparing") {
        throw AppError.rule("To take a ready ticket back, use Recall and say why.");
      }

      const now = new Date();
      const updates: Partial<typeof preparationTickets.$inferInsert> = {
        status: toStatus,
        updatedAt: now,
      };

      if (toStatus === "accepted") updates.acceptedAt = now;
      if (toStatus === "preparing") updates.preparingAt = now;
      if (toStatus === "ready") {
        updates.readyAt = now;
        // Ready again: it is no longer "back in the kitchen" (issue #79).
        updates.recalledAt = null;
        updates.recallReason = null;
      }
      if (toStatus === "cancelled") {
        updates.cancelledAt = now;
        updates.cancelledReason = reason ?? null;
      }

      await tx
        .update(preparationTickets)
        .set(updates)
        .where(eq(preparationTickets.id, ticketId));

      await tx.insert(ticketStatusHistory).values({
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        ticketId,
        fromStatus: currentStatus,
        toStatus,
        actorType: "staff",
        actorId: ctx.userId,
        reason: reason ?? null,
        occurredAt: now,
      });

      const payload = {
        ticketId,
        orderId: ticket.orderId,
        orderNumber: ticket.orderNumber,
        stationId: ticket.stationId,
        fromStatus: currentStatus,
        toStatus,
        isTest: ticket.isTest,
      };

      await emitEvent(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        type: "ticket.status_changed",
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload,
      });

      await emitEvent(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        type: `ticket.${toStatus}`,
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload,
      });

      // Synchronize parent order status with order row locked (Tech_5.3.3)
      const allOrderTickets = await tx
        .select()
        .from(preparationTickets)
        .where(eq(preparationTickets.orderId, ticket.orderId))
        .for("update");

      const [parentOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, ticket.orderId))
        .for("update")
        .limit(1);

      let finalOrderStatus = (parentOrder?.status ?? "confirmed") as OrderStatus;

      if (parentOrder && parentOrder.status !== "cancelled" && parentOrder.status !== "settled") {
        const nonCancelled = allOrderTickets.filter((t) => t.status !== "cancelled");

        if (nonCancelled.length === 0) {
          // All tickets cancelled
          await transitionOrder(tx, parentOrder.id, "cancelled", {
            actorType: "system",
            actorId: "tickets_cancelled",
            reason: "All station tickets were cancelled",
          });
          finalOrderStatus = "cancelled";
        } else if (
          nonCancelled.length > 0 &&
          nonCancelled.every((t) => t.status === "ready")
        ) {
          // All non-cancelled tickets are ready (HLD_5.3.2)
          if (parentOrder.status !== "ready" && parentOrder.status !== "served") {
            await transitionOrder(tx, parentOrder.id, "ready", {
              actorType: "system",
              actorId: "all_tickets_ready",
            });
            finalOrderStatus = "ready";
          }
        } else if (
          toStatus === "preparing" &&
          parentOrder.status === "confirmed"
        ) {
          // Preparation started in kitchen
          await transitionOrder(tx, parentOrder.id, "in_preparation", {
            actorType: "system",
            actorId: "ticket_preparing",
          });
          finalOrderStatus = "in_preparation";
        }
      }

      return { ticketId, status: toStatus, orderStatus: finalOrderStatus };
    });
  },
);

/**
 * Reassigns a ticket to another station (Tech_5.7.2).
 */
export const reassignTicket = defineService(
  "tickets.reassignTicket",
  async (
    ctx: TenantContext,
    ticketId: string,
    newStationId: string,
  ): Promise<{ ticketId: string; stationId: string }> => {
    return forTenant(ctx, async (tx) => {
      const [ticket] = await tx
        .select()
        .from(preparationTickets)
        .where(eq(preparationTickets.id, ticketId))
        .for("update")
        .limit(1);

      if (!ticket) throw AppError.notFound("Ticket not found");

      if (!can(ctx, "tickets.reassign", { branchId: ticket.branchId })) {
        throw AppError.forbidden("You do not have permission to reassign tickets.");
      }

      const [newStation] = await tx
        .select()
        .from(stations)
        .where(
          and(
            eq(stations.id, newStationId),
            eq(stations.branchId, ticket.branchId),
          ),
        )
        .limit(1);

      if (!newStation) {
        throw AppError.notFound("Target station does not exist in this outlet.");
      }

      const now = new Date();
      await tx
        .update(preparationTickets)
        .set({
          stationId: newStationId,
          stationKey: newStation.key,
          updatedAt: now,
        })
        .where(eq(preparationTickets.id, ticketId));

      await tx.insert(ticketStatusHistory).values({
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        ticketId,
        fromStatus: ticket.status,
        toStatus: ticket.status,
        actorType: "staff",
        actorId: ctx.userId,
        reason: `Reassigned to counter ${newStation.name}`,
        occurredAt: now,
      });

      await emitEvent(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        type: "ticket.reassigned",
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload: {
          ticketId,
          previousStationId: ticket.stationId,
          newStationId,
          newStationKey: newStation.key,
        },
      });

      return { ticketId, stationId: newStationId };
    });
  },
);

/**
 * Lists tickets for the kitchen board (UX_5.3, Tech_5.3).
 * Filterable by station. Returns active tickets with items, table, elapsed times,
 * and sibling station progress indicators (UX_5.3.4).
 */
export const listTickets = defineService(
  "tickets.listTickets",
  async (
    ctx: TenantContext,
    branchId: string,
    stationId?: string,
  ): Promise<PreparationTicketView[]> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "tickets.view", { branchId, stationId })) {
        throw AppError.forbidden("You do not have access to kitchen tickets.");
      }

      const conditions = [
        eq(preparationTickets.branchId, branchId),
        inArray(preparationTickets.status, ["queued", "accepted", "preparing", "ready"]),
      ];

      if (stationId) {
        conditions.push(eq(preparationTickets.stationId, stationId));
      }

      const ticketRows = await tx
        .select()
        .from(preparationTickets)
        .where(and(...conditions))
        .orderBy(preparationTickets.createdAt);

      if (ticketRows.length === 0) return [];

      const ticketIds = ticketRows.map((t) => t.id);
      const orderIds = [...new Set(ticketRows.map((t) => t.orderId))];
      const tableIds = [...new Set(ticketRows.map((t) => t.tableId))];

      const [itemsRows, allOrderTickets, tableRows, branchStations, parentOrders] = await Promise.all([
        tx
          .select()
          .from(ticketItems)
          .where(inArray(ticketItems.ticketId, ticketIds)),
        tx
          .select()
          .from(preparationTickets)
          .where(inArray(preparationTickets.orderId, orderIds)),
        tx
          .select({ id: tables.id, label: tables.label })
          .from(tables)
          .where(inArray(tables.id, tableIds)),
        tx
          .select({ id: stations.id, name: stations.name, key: stations.key })
          .from(stations)
          .where(eq(stations.branchId, branchId)),
        tx
          .select({ id: orders.id, status: orders.status })
          .from(orders)
          .where(inArray(orders.id, orderIds)),
      ]);

      // The minutes were copied onto the order line when it was placed. Orders from before that have none, and show no estimate.
      const lineIds = itemsRows.map((i) => i.orderLineId);
      const prepRows =
        lineIds.length > 0
          ? await tx
              .select({ id: orderLines.id, prepMinutes: orderLines.prepMinutes })
              .from(orderLines)
              .where(inArray(orderLines.id, lineIds))
          : [];
      const prepByLine = new Map(prepRows.map((r) => [r.id, r.prepMinutes]));

      const tableMap = new Map(tableRows.map((t) => [t.id, t.label]));
      const stationMap = new Map(branchStations.map((s) => [s.id, s.name]));
      const orderStatusMap = new Map(parentOrders.map((o) => [o.id, o.status as OrderStatus]));

      const activeTicketRows = ticketRows.filter((t) => {
        if (t.servedAt) return false;
        const os = orderStatusMap.get(t.orderId);
        return os !== "served" && os !== "settled" && os !== "cancelled";
      });

      const itemsByTicket = new Map<string, typeof itemsRows>();
      for (const item of itemsRows) {
        const list = itemsByTicket.get(item.ticketId) ?? [];
        list.push(item);
        itemsByTicket.set(item.ticketId, list);
      }

      const ticketsByOrder = new Map<string, typeof allOrderTickets>();
      for (const t of allOrderTickets) {
        const list = ticketsByOrder.get(t.orderId) ?? [];
        list.push(t);
        ticketsByOrder.set(t.orderId, list);
      }

      return activeTicketRows.map((t) => {
        const siblings = (ticketsByOrder.get(t.orderId) ?? [])
          .filter((s) => s.id !== t.id)
          .map((s) => ({
            stationKey: s.stationKey,
            stationName: s.stationId ? (stationMap.get(s.stationId) ?? s.stationKey) : s.stationKey,
            status: s.status as TicketStatus,
          }));

        const items = (itemsByTicket.get(t.id) ?? []).map((i) => ({
          id: i.id,
          itemName: i.itemName,
          variantName: i.variantName,
          dietaryMark: i.dietaryMark,
          quantity: i.quantity,
          modifiers: i.modifiers ?? [],
          note: i.note,
          prepMinutes: prepByLine.get(i.orderLineId) ?? null,
        }));

        return {
          id: t.id,
          orderId: t.orderId,
          orderNumber: t.orderNumber,
          tableId: t.tableId,
          tableLabel: tableMap.get(t.tableId) ?? "Table",
          stationId: t.stationId,
          stationName: t.stationId ? (stationMap.get(t.stationId) ?? t.stationKey) : "Unassigned",
          stationKey: t.stationKey,
          status: t.status as TicketStatus,
          items,
          estimateMinutes: orderEstimateMinutes(items),
          siblingTickets: siblings,
          orderStatus: (orderStatusMap.get(t.orderId) ?? "confirmed") as OrderStatus,
          isTest: t.isTest,
          acceptedAt: t.acceptedAt ? t.acceptedAt.toISOString() : null,
          preparingAt: t.preparingAt ? t.preparingAt.toISOString() : null,
          readyAt: t.readyAt ? t.readyAt.toISOString() : null,
          servedAt: t.servedAt ? t.servedAt.toISOString() : null,
          recalledAt: t.recalledAt ? t.recalledAt.toISOString() : null,
          recallReason: t.recallReason,
          createdAt: t.createdAt.toISOString(),
        };
      });
    });
  },
);
