import { and, eq, ne } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { billLines, bills, recalculateBillTx } from "@/modules/billing";
import { orders, preparationTickets, ticketStatusHistory, type OrderStatus } from "./schema";
import { CANCELLATION_REASONS } from "./cancellation-reasons";
import { transitionOrder } from "./transition";

export { CANCELLATION_REASONS };

/**
 * Cancels every live ticket of an order, with history and events. Shared by cancelling an order and by declining one that
 * was already confirmed, so both leave the kitchen the same way.
 */
export async function cancelOrderTickets(
  tx: Tx,
  order: Pick<typeof orders.$inferSelect, "id" | "organizationId" | "branchId">,
  tickets: (typeof preparationTickets.$inferSelect)[],
  reason: string,
  options: { actorId: string | null; isWaste: boolean },
): Promise<void> {
  const now = new Date();
  for (const ticket of tickets) {
    if (ticket.status === "cancelled") continue;

    await tx
      .update(preparationTickets)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelledReason: reason,
        isWaste: options.isWaste || ticket.isWaste,
        updatedAt: now,
      })
      .where(eq(preparationTickets.id, ticket.id));

    await tx.insert(ticketStatusHistory).values({
      organizationId: order.organizationId,
      branchId: order.branchId,
      ticketId: ticket.id,
      fromStatus: ticket.status,
      toStatus: "cancelled",
      actorType: "staff",
      actorId: options.actorId,
      reason,
      occurredAt: now,
    });

    await emitEvent(tx, {
      organizationId: order.organizationId,
      branchId: order.branchId,
      type: "ticket.cancelled",
      aggregateType: "ticket",
      aggregateId: ticket.id,
      payload: {
        ticketId: ticket.id,
        orderId: order.id,
        reason,
        isWaste: options.isWaste,
      },
    });
  }
}

/**
 * Cancels the unfinished tickets of an order and then the order, inside the caller's transaction. The caller holds the order row
 * and has checked who may do this. A ticket that was already being cooked, or was ready, counts as waste. Returns whether any
 * of it was waste. Used when a table is closed (issue #55).
 */
export async function cancelOrderRowsTx(
  tx: Tx,
  order: typeof orders.$inferSelect,
  tickets: (typeof preparationTickets.$inferSelect)[],
  reason: string,
  actorId: string | null,
): Promise<{ isWaste: boolean }> {
  const isWaste = tickets.some((t) => t.status === "preparing" || t.status === "ready");
  await cancelOrderTickets(tx, order, tickets, reason, { actorId, isWaste });
  await transitionOrder(tx, order.id, "cancelled", { actorType: "staff", actorId, reason });
  return { isWaste };
}

/**
 * Cancels an order following the preparation cutoff rule (Tech_5.7.1, HLD_5.7.1, UX_5.7.1):
 * - Before preparation starts (all tickets in queued/accepted): requires `orders.cancel`.
 * - After preparation starts (any ticket in preparing/ready): requires `voids.issue` (sensitive),
 *   and marks tickets as wastage (`is_waste = true`).
 *
 * An order that is on a bill with a payment cannot be cancelled (issue #56). The bill is frozen once money is taken, so the
 * guest would go on being charged for food that was cancelled. Cancelling it needs the bill corrected first. An order that is
 * not on the bill yet can still be cancelled, and on a bill with no payment the cancelled order comes off the bill at once.
 */
export const cancelOrder = defineService(
  "orders.cancelOrder",
  async (
    ctx: TenantContext,
    orderId: string,
    reason: string,
  ): Promise<{ orderId: string; status: OrderStatus; isWaste: boolean }> => {
    return forTenant(ctx, async (tx) => {
      const [peek] = await tx
        .select({ tableSessionId: orders.tableSessionId })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (!peek) throw AppError.notFound("Order not found");

      // The bill is taken before the order, as a payment takes it before the orders it settles, so the two cannot wait on each other.
      const [bill] = await tx
        .select()
        .from(bills)
        .where(and(eq(bills.tableSessionId, peek.tableSessionId), ne(bills.status, "void")))
        .for("update")
        .limit(1);

      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!order) throw AppError.notFound("Order not found");

      if (order.status === "cancelled") {
        return { orderId: order.id, status: "cancelled", isWaste: false };
      }

      if (order.status === "rejected" || order.status === "settled") {
        throw AppError.rule(`Cannot cancel an order in ${order.status} state.`);
      }

      const tickets = await tx
        .select()
        .from(preparationTickets)
        .where(eq(preparationTickets.orderId, order.id))
        .for("update");

      const hasStartedPreparation = tickets.some(
        (t) => t.status === "preparing" || t.status === "ready",
      );

      // Enforce permission cutoff
      if (hasStartedPreparation) {
        if (!can(ctx, "voids.issue", { branchId: order.branchId })) {
          throw AppError.forbidden(
            "Preparation has already started for this order. Cancelling requires void permission.",
          );
        }
      } else {
        if (!can(ctx, "orders.cancel", { branchId: order.branchId })) {
          throw AppError.forbidden("You do not have permission to cancel orders.");
        }
      }

      if (bill?.frozenAt) {
        const [onBill] = await tx
          .select({ id: billLines.id })
          .from(billLines)
          .where(and(eq(billLines.billId, bill.id), eq(billLines.orderId, order.id)))
          .limit(1);
        if (onBill) {
          throw AppError.rule(
            "This order is already on a bill that has a payment, so it cannot be cancelled. Take the payment, or refund the guest, and close the table.",
          );
        }
      }

      const { isWaste } = await cancelOrderRowsTx(tx, order, tickets, reason, ctx.userId ?? null);

      // A bill nobody has paid yet is worked out again, so the totals saved on it already leave the cancelled order out.
      if (bill && !bill.frozenAt && bill.status !== "paid") {
        await recalculateBillTx(tx, bill.id);
      }

      return { orderId: order.id, status: "cancelled", isWaste };
    });
  },
);
