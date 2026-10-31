import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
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
 * Cancels an order following the preparation cutoff rule (Tech_5.7.1, HLD_5.7.1, UX_5.7.1):
 * - Before preparation starts (all tickets in queued/accepted): requires `orders.cancel`.
 * - After preparation starts (any ticket in preparing/ready): requires `voids.issue` (sensitive),
 *   and marks tickets as wastage (`is_waste = true`).
 */
export const cancelOrder = defineService(
  "orders.cancelOrder",
  async (
    ctx: TenantContext,
    orderId: string,
    reason: string,
  ): Promise<{ orderId: string; status: OrderStatus; isWaste: boolean }> => {
    return forTenant(ctx, async (tx) => {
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

      const isWaste = hasStartedPreparation;

      await cancelOrderTickets(tx, order, tickets, reason, { actorId: ctx.userId, isWaste });

      // Transition order to cancelled
      const updated = await transitionOrder(tx, order.id, "cancelled", {
        actorType: "staff",
        actorId: ctx.userId,
        reason,
      });

      return { orderId: updated.id, status: "cancelled", isWaste };
    });
  },
);
