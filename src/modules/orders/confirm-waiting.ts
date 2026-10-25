import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { registerWaitingOrdersConfirmer } from "@/modules/outlets";
import { orderLines, orders } from "./schema";
import { createTicketsForOrder } from "./tickets";
import { transitionOrder, type TransitionActor } from "./transition";

/**
 * Confirms every order waiting at an outlet and sends each one to its kitchen stations, inside the caller's
 * transaction. Used by "Confirm all" and when an Admin turns order confirmation off, so an order that was
 * waiting never gets stranded with nobody left to confirm it. Returns how many orders were confirmed.
 */
export async function confirmWaitingOrders(tx: Tx, branchId: string, actor: TransitionActor): Promise<number> {
  const waiting = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.branchId, branchId), eq(orders.status, "pending_confirmation")))
    .for("update");

  for (const row of waiting) {
    const order = await transitionOrder(tx, row.id, "confirmed", actor);
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id));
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
  }

  return waiting.length;
}

// Register with outlets module
registerWaitingOrdersConfirmer((tx, branchId, actorId) =>
  confirmWaitingOrders(tx, branchId, {
    actorType: "staff",
    actorId,
    reason: "Order confirmation was turned off",
  }),
);
