import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { emitEvent } from "@/lib/outbox";
import { orders, orderStatusHistory, tableSessions, type OrderStatus } from "./schema";

/**
 * Order state machine (Tech_5.1.1, HLD_5.1.1, PRD_5.1.1).
 * Allowed transitions:
 * pending_confirmation -> confirmed -> in_preparation -> ready -> served -> settled
 * plus rejected (from pending, or from confirmed before the kitchen starts, issue #39) and cancelled.
 */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_confirmation: ["confirmed", "rejected", "cancelled"],
  confirmed: ["in_preparation", "ready", "rejected", "cancelled"],
  in_preparation: ["ready", "cancelled"],
  // A ready order goes back to in_preparation when the kitchen recalls one of its tickets (issue #79). Served and settled never go back.
  ready: ["served", "cancelled", "in_preparation"],
  served: ["settled"],
  settled: [],
  rejected: [],
  cancelled: [],
};

export type TransitionActor = {
  actorType: "staff" | "system" | "customer";
  actorId?: string | null;
  reason?: string | null;
};

/**
 * Transitions an order to a new state with database row locking (Tech_5.1.1).
 * Locks the row with FOR UPDATE, verifies the transition is allowed, writes
 * status history, emits outbox events, and returns the updated order.
 */
export async function transitionOrder(
  tx: Tx,
  orderId: string,
  toStatus: OrderStatus,
  actor: TransitionActor,
): Promise<typeof orders.$inferSelect> {
  const [order] = await tx
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .for("update")
    .limit(1);

  if (!order) {
    throw AppError.notFound("Order not found");
  }

  const currentStatus = order.status as OrderStatus;

  // Idempotent: if already in the target status, return existing row
  if (currentStatus === toStatus) {
    return order;
  }

  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(toStatus)) {
    throw AppError.rule(
      `Cannot transition order from ${currentStatus} to ${toStatus}.`,
    );
  }

  // An order cannot be confirmed, and so cannot be cooked, on a table that has been closed (issue #55). Every way of confirming an
  // order goes through here, so this is the one place that keeps it from happening.
  if (toStatus === "confirmed") {
    const [session] = await tx
      .select({ status: tableSessions.status })
      .from(tableSessions)
      .where(eq(tableSessions.id, order.tableSessionId))
      .limit(1);
    if (session?.status === "closed") {
      throw AppError.rule("This table is closed, so its orders can no longer be confirmed.");
    }
  }

  const now = new Date();
  const [updated] = await tx
    .update(orders)
    .set({
      status: toStatus,
      statusChangedAt: now,
      rejectedReason: toStatus === "rejected" ? actor.reason ?? null : order.rejectedReason,
      updatedAt: now,
    })
    .where(eq(orders.id, orderId))
    .returning();

  if (!updated) {
    throw new Error("Failed to update order status");
  }

  await tx.insert(orderStatusHistory).values({
    organizationId: order.organizationId,
    branchId: order.branchId,
    orderId: order.id,
    fromStatus: currentStatus,
    toStatus,
    actorType: actor.actorType,
    actorId: actor.actorId ?? null,
    reason: actor.reason ?? null,
    occurredAt: now,
  });

  const payload = {
    orderId: order.id,
    orderNumber: order.orderNumber,
    tableId: order.tableId,
    tableSessionId: order.tableSessionId,
    fromStatus: currentStatus,
    toStatus,
    reason: actor.reason ?? null,
    isTest: order.isTest,
  };

  await emitEvent(tx, {
    organizationId: order.organizationId,
    branchId: order.branchId,
    type: "order.status_changed",
    aggregateType: "order",
    aggregateId: order.id,
    payload,
  });

  await emitEvent(tx, {
    organizationId: order.organizationId,
    branchId: order.branchId,
    type: `order.${toStatus}`,
    aggregateType: "order",
    aggregateId: order.id,
    payload,
  });

  return updated;
}
