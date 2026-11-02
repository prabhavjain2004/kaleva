import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { setSoldOut } from "@/modules/menu";
import { assertBranchVisible } from "@/modules/tenancy";
import { tables } from "@/modules/tables/schema";
import { isCannotMakeReason, isDelayReason, isRecallReason } from "./kitchen-reasons";
import {
  orderLines,
  orders,
  preparationTickets,
  ticketFlags,
  ticketItems,
  ticketStatusHistory,
  type TicketFlagKind,
} from "./schema";
import { ALLOWED_TICKET_TRANSITIONS } from "./tickets";
import { transitionOrder } from "./transition";

/**
 * What the kitchen can say about a ticket besides moving it forward (issue #79):
 * - **Recall**: a ready ticket goes back to preparing, with a reason. Never once the order is served.
 * - **Running late**: a reason and perhaps a new time. The ticket does not move.
 * - **Can't make this**: a dish on the ticket cannot be made. It may also switch the dish to sold out at this outlet. It changes nothing
 *   on the order by itself: a person decides to replace the dish, remove it or decline the order.
 * Every one is written to the audit log and the outbox, and every one needs `tickets.update` for the ticket's counter.
 */

type TicketRow = typeof preparationTickets.$inferSelect;

function requireTicketUpdate(ctx: TenantContext, ticket: Pick<TicketRow, "branchId" | "stationId">): void {
  if (!can(ctx, "tickets.update", { branchId: ticket.branchId, stationId: ticket.stationId ?? undefined })) {
    throw AppError.forbidden("You do not have permission to update tickets for this counter.");
  }
}

/** Orders that have ended: nothing about their tickets can be changed or needs a decision any more. */
const ENDED_ORDER_STATUSES = ["served", "settled", "cancelled", "rejected"] as const;

/* ---------- A. Recall ---------- */

export const recallTicket = defineService(
  "tickets.recallTicket",
  async (
    ctx: TenantContext,
    ticketId: string,
    reason: string,
  ): Promise<{ ticketId: string; orderStatus: string }> => {
    if (!isRecallReason(reason)) throw AppError.validation("Choose why the ticket is being taken back.");
    return forTenant(ctx, async (tx) => {
      const [peek] = await tx.select().from(preparationTickets).where(eq(preparationTickets.id, ticketId)).limit(1);
      if (!peek) throw AppError.notFound("Ticket not found");
      requireTicketUpdate(ctx, peek);

      // The order is locked before the ticket, as serving does, so recalling and serving at the same moment wait for each other.
      const [order] = await tx.select().from(orders).where(eq(orders.id, peek.orderId)).for("update").limit(1);
      if (!order) throw AppError.notFound("Order not found");
      if ((ENDED_ORDER_STATUSES as readonly string[]).includes(order.status)) {
        throw AppError.rule("This order has already been served, so its ticket cannot be taken back.");
      }
      const [ticket] = await tx
        .select()
        .from(preparationTickets)
        .where(eq(preparationTickets.id, ticketId))
        .for("update")
        .limit(1);
      if (!ticket) throw AppError.notFound("Ticket not found");
      if (ticket.status !== "ready" || !ALLOWED_TICKET_TRANSITIONS.ready.includes("preparing")) {
        throw AppError.rule("Only a ready ticket can be taken back.");
      }

      const now = new Date();
      await tx
        .update(preparationTickets)
        .set({
          status: "preparing",
          preparingAt: now,
          readyAt: null,
          recalledAt: now,
          recallReason: reason,
          updatedAt: now,
        })
        .where(eq(preparationTickets.id, ticketId));
      await tx.insert(ticketStatusHistory).values({
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        ticketId,
        fromStatus: "ready",
        toStatus: "preparing",
        actorType: "staff",
        actorId: ctx.userId,
        reason,
        occurredAt: now,
      });

      // If every ticket was ready the order was ready; it is being made again.
      let orderStatus = order.status;
      if (order.status === "ready") {
        await transitionOrder(tx, order.id, "in_preparation", {
          actorType: "staff",
          actorId: ctx.userId,
          reason: `Back in the kitchen: ${reason}`,
        });
        orderStatus = "in_preparation";
      }

      const payload = {
        ticketId,
        orderId: ticket.orderId,
        orderNumber: ticket.orderNumber,
        stationId: ticket.stationId,
        fromStatus: "ready",
        toStatus: "preparing",
        reason,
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
        type: "ticket.recalled",
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload,
      });
      await audit(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "ticket.recalled",
        entity: { type: "ticket", id: ticketId },
        before: { status: "ready" },
        after: { status: "preparing", orderStatus },
        reason,
        requestId: ctx.requestId ?? null,
      });
      return { ticketId, orderStatus };
    });
  },
);

/* ---------- B. Running late ---------- */

export const flagTicketDelay = defineService(
  "tickets.flagTicketDelay",
  async (
    ctx: TenantContext,
    ticketId: string,
    input: { reason: string; newEstimateMinutes?: number | null },
  ): Promise<{ flagId: string }> => {
    if (!isDelayReason(input.reason)) throw AppError.validation("Choose why the ticket is running late.");
    const minutes = input.newEstimateMinutes ?? null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 600)) {
      throw AppError.validation("Use a whole number of minutes, 1 to 600.");
    }
    return forTenant(ctx, async (tx) => {
      const [ticket] = await tx.select().from(preparationTickets).where(eq(preparationTickets.id, ticketId)).for("update").limit(1);
      if (!ticket) throw AppError.notFound("Ticket not found");
      requireTicketUpdate(ctx, ticket);
      if (ticket.status !== "accepted" && ticket.status !== "preparing") {
        throw AppError.rule("Only a ticket that has been accepted or is being made can be marked as running late.");
      }
      const [flag] = await tx
        .insert(ticketFlags)
        .values({
          organizationId: ticket.organizationId,
          branchId: ticket.branchId,
          ticketId,
          kind: "delay",
          reason: input.reason,
          newEstimateMinutes: minutes,
          createdBy: ctx.userId,
        })
        .returning({ id: ticketFlags.id });
      await emitEvent(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        type: "ticket.delayed",
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload: { ticketId, orderId: ticket.orderId, orderNumber: ticket.orderNumber, reason: input.reason, newEstimateMinutes: minutes, isTest: ticket.isTest },
      });
      await audit(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "ticket.delay_flagged",
        entity: { type: "ticket", id: ticketId },
        after: { reason: input.reason, newEstimateMinutes: minutes },
        requestId: ctx.requestId ?? null,
      });
      return { flagId: flag!.id };
    });
  },
);

/* ---------- C. Can't make this ---------- */

export const flagCannotMake = defineService(
  "tickets.flagCannotMake",
  async (
    ctx: TenantContext,
    ticketId: string,
    input: { ticketItemId: string; reason: string; markSoldOut?: boolean },
  ): Promise<{ flagId: string; soldOut: boolean }> => {
    if (!isCannotMakeReason(input.reason)) throw AppError.validation("Choose why the dish cannot be made.");
    const wantsSoldOut = input.markSoldOut === true;

    // Read first, so the dish can be switched to sold out (its own checked service) before the flag is written.
    const found = await forTenant(ctx, async (tx) => {
      const [ticket] = await tx.select().from(preparationTickets).where(eq(preparationTickets.id, ticketId)).limit(1);
      if (!ticket) throw AppError.notFound("Ticket not found");
      requireTicketUpdate(ctx, ticket);
      if (ticket.status === "ready" || ticket.status === "cancelled") {
        throw AppError.rule("This ticket is already finished.");
      }
      const [line] = await tx
        .select({ itemName: ticketItems.itemName, orderLineId: ticketItems.orderLineId })
        .from(ticketItems)
        .where(and(eq(ticketItems.id, input.ticketItemId), eq(ticketItems.ticketId, ticketId)))
        .limit(1);
      if (!line) throw AppError.notFound("That dish is not on this ticket.");
      const [orderLine] = await tx
        .select({ itemId: orderLines.itemId })
        .from(orderLines)
        .where(eq(orderLines.id, line.orderLineId))
        .limit(1);
      return { ticket, itemName: line.itemName, itemId: orderLine?.itemId ?? null };
    });

    if (wantsSoldOut) {
      if (!can(ctx, "menu.availability", { branchId: found.ticket.branchId })) {
        throw AppError.forbidden("You do not have permission to mark dishes sold out.");
      }
      if (!found.itemId) throw AppError.rule("This dish is no longer on the menu, so it cannot be marked sold out.");
      await setSoldOut(ctx, found.ticket.branchId, { itemId: found.itemId }, true);
    }

    return forTenant(ctx, async (tx) => {
      const [ticket] = await tx.select().from(preparationTickets).where(eq(preparationTickets.id, ticketId)).for("update").limit(1);
      if (!ticket) throw AppError.notFound("Ticket not found");
      const [flag] = await tx
        .insert(ticketFlags)
        .values({
          organizationId: ticket.organizationId,
          branchId: ticket.branchId,
          ticketId,
          kind: "cannot_make",
          ticketItemId: input.ticketItemId,
          reason: input.reason,
          soldOutSet: wantsSoldOut,
          createdBy: ctx.userId,
        })
        .returning({ id: ticketFlags.id });
      await emitEvent(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        type: "ticket.cannot_make",
        aggregateType: "ticket",
        aggregateId: ticketId,
        payload: {
          ticketId,
          flagId: flag!.id,
          orderId: ticket.orderId,
          orderNumber: ticket.orderNumber,
          tableId: ticket.tableId,
          itemName: found.itemName,
          reason: input.reason,
          soldOutSet: wantsSoldOut,
          isTest: ticket.isTest,
        },
      });
      await audit(tx, {
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "ticket.cannot_make_flagged",
        entity: { type: "ticket", id: ticketId },
        after: { itemName: found.itemName, reason: input.reason, soldOut: wantsSoldOut },
        requestId: ctx.requestId ?? null,
      });
      return { flagId: flag!.id, soldOut: wantsSoldOut };
    });
  },
);

/** Marks a "can't make this" as decided, or a delay as no longer needed. A decision about an order needs `orders.confirm`. */
export const resolveTicketFlag = defineService(
  "tickets.resolveTicketFlag",
  async (ctx: TenantContext, flagId: string): Promise<void> => {
    await forTenant(ctx, async (tx) => {
      const [flag] = await tx.select().from(ticketFlags).where(eq(ticketFlags.id, flagId)).for("update").limit(1);
      if (!flag) throw AppError.notFound("Flag not found");
      await assertBranchVisible(tx, flag.branchId);
      const permission = flag.kind === "cannot_make" ? "orders.confirm" : "tickets.update";
      if (!can(ctx, permission, { branchId: flag.branchId })) {
        throw AppError.forbidden("You do not have permission to resolve this.");
      }
      if (flag.resolvedAt) return;
      await tx
        .update(ticketFlags)
        .set({ resolvedAt: new Date(), resolvedBy: ctx.userId })
        .where(eq(ticketFlags.id, flagId));
      await audit(tx, {
        organizationId: flag.organizationId,
        branchId: flag.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "ticket.flag_resolved",
        entity: { type: "ticket", id: flag.ticketId },
        after: { kind: flag.kind },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/* ---------- Reading ---------- */

export type KitchenFlagView = {
  id: string;
  kind: TicketFlagKind;
  ticketId: string;
  orderId: string;
  orderNumber: number;
  tableLabel: string;
  /** The dish that cannot be made, for `cannot_make`. */
  itemName: string | null;
  reason: string;
  newEstimateMinutes: number | null;
  soldOutSet: boolean;
  createdAt: string;
};

/**
 * The flags still in force at an outlet: a delay while its ticket is accepted or being made, and a "cannot make" until it is resolved
 * or its ticket or order ends. Anyone who can see tickets or orders there may read them.
 */
export const listOpenKitchenFlags = defineService(
  "tickets.listOpenKitchenFlags",
  async (ctx: TenantContext, branchId: string): Promise<KitchenFlagView[]> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "tickets.view", { branchId }) && !can(ctx, "orders.view", { branchId })) {
        throw AppError.forbidden("You do not have permission to see kitchen flags.");
      }
      const rows = await tx
        .select({
          flag: ticketFlags,
          ticketStatus: preparationTickets.status,
          orderId: preparationTickets.orderId,
          orderNumber: preparationTickets.orderNumber,
          tableId: preparationTickets.tableId,
          orderStatus: orders.status,
        })
        .from(ticketFlags)
        .innerJoin(preparationTickets, eq(preparationTickets.id, ticketFlags.ticketId))
        .innerJoin(orders, eq(orders.id, preparationTickets.orderId))
        .where(and(eq(ticketFlags.branchId, branchId), isNull(ticketFlags.resolvedAt)))
        .orderBy(desc(ticketFlags.createdAt))
        .limit(200);
      const live = rows.filter((r) => {
        if ((ENDED_ORDER_STATUSES as readonly string[]).includes(r.orderStatus)) return false;
        if (r.ticketStatus === "cancelled") return false;
        if (r.flag.kind === "delay") return r.ticketStatus === "accepted" || r.ticketStatus === "preparing" || r.ticketStatus === "queued";
        return true;
      });
      if (live.length === 0) return [];
      const itemIds = live.flatMap((r) => (r.flag.ticketItemId ? [r.flag.ticketItemId] : []));
      const [tableRows, itemRows] = await Promise.all([
        tx.select({ id: tables.id, label: tables.label }).from(tables).where(inArray(tables.id, [...new Set(live.map((r) => r.tableId))])),
        itemIds.length > 0
          ? tx.select({ id: ticketItems.id, name: ticketItems.itemName }).from(ticketItems).where(inArray(ticketItems.id, itemIds))
          : Promise.resolve([] as { id: string; name: string }[]),
      ]);
      const tableLabel = new Map(tableRows.map((t) => [t.id, t.label]));
      const itemName = new Map(itemRows.map((i) => [i.id, i.name]));
      return live.map(
        (r): KitchenFlagView => ({
          id: r.flag.id,
          kind: r.flag.kind as TicketFlagKind,
          ticketId: r.flag.ticketId,
          orderId: r.orderId,
          orderNumber: r.orderNumber,
          tableLabel: tableLabel.get(r.tableId) ?? "Table",
          itemName: r.flag.ticketItemId ? (itemName.get(r.flag.ticketItemId) ?? null) : null,
          reason: r.flag.reason,
          newEstimateMinutes: r.flag.newEstimateMinutes,
          soldOutSet: r.flag.soldOutSet,
          createdAt: r.flag.createdAt.toISOString(),
        }),
      );
    });
  },
);
