import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { auditLogs } from "@/modules/audit/schema";
import { loadEffectiveMenu } from "@/modules/menu";
import { priceCart, type PricingSettings } from "@/modules/pricing";
import { assertBranchVisible, getBranchDetails, getBranchSettingsValues, isBranchOpen } from "@/modules/tenancy";
import { tables } from "@/modules/tables/schema";
import {
  orderLines,
  orders,
  preparationTickets,
  sessionParticipants,
  type OrderStatus,
} from "./schema";
import { cancelOrderTickets } from "./cancellation";
import { confirmWaitingOrders } from "./confirm-waiting";
import { createTicketsForOrder } from "./tickets";
import { transitionOrder } from "./transition";

export type PendingOrderItemView = {
  id: string;
  itemName: string;
  variantName: string;
  dietaryMark: string;
  quantity: number;
  modifiers: { id: string; name: string; pricePaise: number }[];
  note: string | null;
  unitTotalPaise: number;
  lineAmountPaise: number;
};

export type PendingOrderView = {
  id: string;
  orderNumber: number;
  tableId: string;
  tableLabel: string;
  participantName: string;
  placedAt: string;
  ageMinutes: number;
  isLate: boolean;
  confirmationTimeoutMinutes: number;
  items: PendingOrderItemView[];
  subtotalPaise: number;
  totalPaise: number;
  isTest: boolean;
};

/**
 * Lists orders waiting for confirmation for a branch, oldest first (Tech_5.2.1, UX_5.2.1).
 */
export const listPendingOrders = defineService(
  "orders.listPendingOrders",
  async (ctx: TenantContext, branchId: string): Promise<PendingOrderView[]> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "orders.view", { branchId })) {
        throw AppError.forbidden("You do not have permission to view pending orders.");
      }

      const pendingOrders = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.branchId, branchId),
            eq(orders.status, "pending_confirmation"),
          ),
        )
        .orderBy(asc(orders.placedAt));

      if (pendingOrders.length === 0) return [];

      const orderIds = pendingOrders.map((o) => o.id);
      const tableIds = [...new Set(pendingOrders.map((o) => o.tableId))];
      const participantIds = [...new Set(pendingOrders.map((o) => o.participantId))];

      const [linesRows, tableRows, participantRows] = await Promise.all([
        tx.select().from(orderLines).where(inArray(orderLines.orderId, orderIds)),
        tx.select({ id: tables.id, label: tables.label }).from(tables).where(inArray(tables.id, tableIds)),
        tx
          .select({ id: sessionParticipants.id, name: sessionParticipants.displayName })
          .from(sessionParticipants)
          .where(inArray(sessionParticipants.id, participantIds)),
      ]);

      const tableMap = new Map(tableRows.map((t) => [t.id, t.label]));
      const participantMap = new Map(participantRows.map((p) => [p.id, p.name]));

      const linesByOrder = new Map<string, typeof linesRows>();
      for (const line of linesRows) {
        const list = linesByOrder.get(line.orderId) ?? [];
        list.push(line);
        linesByOrder.set(line.orderId, list);
      }

      const now = Date.now();

      return pendingOrders.map((o) => {
        const placedTime = o.placedAt.getTime();
        const ageMinutes = Math.floor((now - placedTime) / (60 * 1000));
        const isLate = ageMinutes >= o.confirmationTimeoutMinutes;

        const items: PendingOrderItemView[] = (linesByOrder.get(o.id) ?? []).map((l) => ({
          id: l.id,
          itemName: l.itemName,
          variantName: l.variantName,
          dietaryMark: l.dietaryMark,
          quantity: l.quantity,
          modifiers: l.modifiers ?? [],
          note: l.note,
          unitTotalPaise: l.unitTotalPaise,
          lineAmountPaise: l.lineAmountPaise,
        }));

        return {
          id: o.id,
          orderNumber: o.orderNumber,
          tableId: o.tableId,
          tableLabel: tableMap.get(o.tableId) ?? "Table",
          participantName: participantMap.get(o.participantId) ?? "Guest",
          placedAt: o.placedAt.toISOString(),
          ageMinutes,
          isLate,
          confirmationTimeoutMinutes: o.confirmationTimeoutMinutes,
          items,
          subtotalPaise: o.subtotalPaise,
          totalPaise: o.totalPaise,
          isTest: o.isTest,
        };
      });
    });
  },
);

/**
 * Confirms an order: transitions to confirmed and creates station tickets (Tech_5.2.3).
 */
export const confirmOrder = defineService(
  "orders.confirmOrder",
  async (ctx: TenantContext, orderId: string): Promise<{ orderId: string; status: OrderStatus }> => {
    return forTenant(ctx, async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!order) throw AppError.notFound("Order not found");

      if (!can(ctx, "orders.confirm", { branchId: order.branchId })) {
        throw AppError.forbidden("You do not have permission to confirm orders.");
      }

      if (order.status !== "pending_confirmation") {
        throw AppError.rule("Order is not awaiting confirmation.");
      }

      const updated = await transitionOrder(tx, order.id, "confirmed", {
        actorType: "staff",
        actorId: ctx.userId,
      });

      const lines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, order.id));

      await createTicketsForOrder(
        tx,
        {
          id: order.id,
          organizationId: order.organizationId,
          branchId: order.branchId,
          orderNumber: order.orderNumber,
          tableId: order.tableId,
          isTest: order.isTest,
        },
        lines.map((l) => ({
          id: l.id,
          stationKey: l.stationKey,
          itemName: l.itemName,
          variantName: l.variantName,
          dietaryMark: l.dietaryMark,
          quantity: l.quantity,
          modifiers: l.modifiers,
          note: l.note,
        })),
      );

      return { orderId: updated.id, status: updated.status as OrderStatus };
    });
  },
);

/**
 * Confirms all pending orders for a branch (UX_5.2.1).
 */
export const confirmAllOrders = defineService(
  "orders.confirmAllOrders",
  async (ctx: TenantContext, branchId: string): Promise<{ confirmedCount: number }> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "orders.confirm", { branchId })) {
        throw AppError.forbidden("You do not have permission to confirm orders.");
      }

      const confirmedCount = await confirmWaitingOrders(tx, branchId, {
        actorType: "staff",
        actorId: ctx.userId,
      });

      return { confirmedCount };
    });
  },
);

/**
 * Declines an order with a reason and optional note (Tech_5.2.1, UX_5.2.5). The guest sees the reason. An order waiting
 * for confirmation can always be declined; a confirmed one only until its kitchen tickets are started.
 */
export const declineOrder = defineService(
  "orders.declineOrder",
  async (
    ctx: TenantContext,
    orderId: string,
    reason: string,
    note?: string,
  ): Promise<{ orderId: string; status: OrderStatus }> => {
    return forTenant(ctx, async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!order) throw AppError.notFound("Order not found");

      if (!can(ctx, "orders.confirm", { branchId: order.branchId })) {
        throw AppError.forbidden("You do not have permission to decline orders.");
      }

      const fullReason = note ? `${reason}: ${note}` : reason;

      if (order.status === "confirmed") {
        // An order that went straight to the kitchen (automatic confirmation) can still be declined, with a reason the
        // guest sees, until the kitchen starts it (issue #39). After that it can only be cancelled.
        const tickets = await tx
          .select()
          .from(preparationTickets)
          .where(eq(preparationTickets.orderId, order.id))
          .for("update");
        if (tickets.some((t) => t.status === "preparing" || t.status === "ready" || t.status === "served")) {
          throw AppError.rule("The kitchen has already started this order. Cancel it instead.");
        }
        await cancelOrderTickets(tx, order, tickets, fullReason, { actorId: ctx.userId, isWaste: false });
      } else if (order.status !== "pending_confirmation") {
        throw AppError.rule("Order is not awaiting confirmation.");
      }

      const updated = await transitionOrder(tx, order.id, "rejected", {
        actorType: "staff",
        actorId: ctx.userId,
        reason: fullReason,
      });

      return { orderId: updated.id, status: updated.status as OrderStatus };
    });
  },
);

export const editOrderLineSchema = z.object({
  itemId: z.string(),
  variantId: z.string(),
  quantity: z.number().int().min(1).max(100),
  modifierIds: z.array(z.string()).optional(),
  note: z.string().max(1000).optional(),
});

export const editOrderInputSchema = z.object({
  orderId: z.string(),
  lines: z.array(editOrderLineSchema).min(1).max(60),
  reason: z.string().min(1).max(200),
  noteToCustomer: z.string().max(1000).optional(),
});
export type EditOrderInput = z.infer<typeof editOrderInputSchema>;

/**
 * Edits an order before confirming it: stores revision, updates lines,
 * transitions to confirmed and routes tickets (Tech_5.2.2, UX_5.2.4).
 */
export const editAndConfirmOrder = defineService(
  "orders.editAndConfirmOrder",
  async (
    ctx: TenantContext,
    input: EditOrderInput,
  ): Promise<{ orderId: string; status: OrderStatus; revisionNumber: number }> => {
    return forTenant(ctx, async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, input.orderId))
        .for("update")
        .limit(1);

      if (!order) throw AppError.notFound("Order not found");

      if (!can(ctx, "orders.confirm", { branchId: order.branchId })) {
        throw AppError.forbidden("You do not have permission to edit and confirm orders.");
      }

      if (order.status !== "pending_confirmation") {
        throw AppError.rule("Order is not awaiting confirmation.");
      }

      // Existing lines & totals for revision snapshot
      const existingLines = await tx
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, order.id));

      // Each edit is one audit row holding the order as it was before. The order row is locked above, so counting is safe.
      const [{ n: earlier } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(auditLogs)
        .where(and(eq(auditLogs.action, "order.revised"), eq(auditLogs.entityType, "order"), eq(auditLogs.entityId, order.id)));
      const revisionNumber = earlier + 1;
      const now = new Date();

      await audit(tx, {
        organizationId: order.organizationId,
        branchId: order.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "order.revised",
        entity: { type: "order", id: order.id },
        before: {
          lines: existingLines,
          totals: {
            subtotalPaise: order.subtotalPaise,
            serviceChargePaise: order.serviceChargePaise,
            taxPaise: order.taxPaise,
            roundOffPaise: order.roundOffPaise,
            totalPaise: order.totalPaise,
          },
        },
        after: { revisionNumber, noteToCustomer: input.noteToCustomer ?? null },
        reason: input.reason,
      });

      // Price updated cart
      const branch = await getBranchDetails(tx, order.branchId);
      const settings = await getBranchSettingsValues(tx, order.branchId);
      if (!branch || !settings) throw AppError.notFound("Outlet settings not found.");
      const open = await isBranchOpen(tx, order.branchId, branch.timezone, now);
      const menu = await loadEffectiveMenu(tx, order.branchId, now);

      // The revised order keeps the tax and service-charge terms it was placed under, whatever the outlet has changed since.
      const pricingSettings: PricingSettings = {
        timezone: branch.timezone,
        open,
        orderingEnabled: settings.orderingEnabled,
        tableEnabled: true,
        pricesIncludeTax: order.pricesIncludeTax,
        serviceChargeBps: order.serviceChargeBps,
        serviceChargeTaxable: order.serviceChargeTaxable,
      };

      const priced = priceCart(
        {
          lines: input.lines.map((l) => ({
            itemId: l.itemId,
            variantId: l.variantId,
            quantity: l.quantity,
            modifierIds: l.modifierIds ?? [],
            note: l.note,
          })),
        },
        menu,
        pricingSettings,
        now,
      );

      if (!priced.ok) {
        throw new AppError(
          "rule_violation",
          priced.issues[0]?.message ?? "Some items in the revised order need attention.",
          { details: { reason: "cart_issues", issues: priced.issues } },
        );
      }

      // Replace order lines
      await tx.delete(orderLines).where(eq(orderLines.orderId, order.id));

      const insertedLines = await tx
        .insert(orderLines)
        .values(
          priced.lines.map((l, index) => ({
            organizationId: order.organizationId,
            branchId: order.branchId,
            orderId: order.id,
            lineNo: index + 1,
            itemId: l.itemId,
            itemName: l.itemName,
            variantId: l.variantId,
            variantName: l.variantName,
            dietaryMark: l.dietaryMark,
            stationKey: l.stationKey,
            prepMinutes: l.prepMinutes,
            unitPricePaise: l.unitPricePaise,
            modifiers: l.modifiers.map((m) => ({
              id: m.id,
              name: m.name,
              pricePaise: m.pricePaise,
            })),
            unitTotalPaise: l.unitTotalPaise,
            quantity: l.quantity,
            note: l.note,
            lineAmountPaise: l.lineAmountPaise,
            taxRateBps: l.taxRateBps,
            taxPaise: l.taxPaise,
            taxIncluded: l.taxIncluded,
            serviceChargeSharePaise: l.serviceChargeSharePaise,
          })),
        )
        .returning();

      // Update order totals
      await tx
        .update(orders)
        .set({
          subtotalPaise: priced.totals.subtotalPaise,
          serviceChargePaise: priced.totals.serviceChargePaise,
          taxPaise: priced.totals.taxPaise,
          roundOffPaise: priced.totals.roundOffPaise,
          totalPaise: priced.totals.totalPaise,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id));

      // Transition to confirmed
      const updated = await transitionOrder(tx, order.id, "confirmed", {
        actorType: "staff",
        actorId: ctx.userId,
        reason: `Revised and confirmed: ${input.reason}`,
      });

      // Create tickets for the new lines
      await createTicketsForOrder(
        tx,
        {
          id: order.id,
          organizationId: order.organizationId,
          branchId: order.branchId,
          orderNumber: order.orderNumber,
          tableId: order.tableId,
          isTest: order.isTest,
        },
        insertedLines.map((l) => ({
          id: l.id,
          stationKey: l.stationKey,
          itemName: l.itemName,
          variantName: l.variantName,
          dietaryMark: l.dietaryMark,
          quantity: l.quantity,
          modifiers: l.modifiers,
          note: l.note,
        })),
      );

      await emitEvent(tx, {
        organizationId: order.organizationId,
        branchId: order.branchId,
        type: "order.revised",
        aggregateType: "order",
        aggregateId: order.id,
        payload: {
          orderId: order.id,
          revisionNumber,
          reason: input.reason,
          noteToCustomer: input.noteToCustomer ?? null,
          totalPaise: priced.totals.totalPaise,
        },
      });

      return { orderId: updated.id, status: "confirmed", revisionNumber };
    });
  },
);

/**
 * Marks an order as served to guests (Tech_5.1.1, UX_5.3.1, UX_5.4.1).
 */
export const markOrderServed = defineService(
  "orders.markOrderServed",
  async (ctx: TenantContext, orderId: string): Promise<{ orderId: string; status: "served" }> => {
    return forTenant(ctx, async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!order) throw AppError.notFound("Order not found");

      // Viewing orders is not enough: serving changes the order and its kitchen tickets (issue #58).
      if (!can(ctx, "tickets.update", { branchId: order.branchId })) {
        throw AppError.forbidden("You do not have permission to mark orders served.");
      }

      await transitionOrder(tx, orderId, "served", {
        actorType: "staff",
        actorId: ctx.userId,
      });

      const now = new Date();
      // Only tickets that were actually made are served; a cancelled one stays cancelled.
      await tx
        .update(preparationTickets)
        .set({ servedAt: now, updatedAt: now })
        .where(and(eq(preparationTickets.orderId, orderId), ne(preparationTickets.status, "cancelled")));

      return { orderId, status: "served" };
    });
  },
);
