import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { registerWaitingOrdersConfirmer } from "@/modules/outlets";
import { orderLines, orders, tableSessions } from "./schema";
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

  // An order left waiting on a table that has since been closed is declined, not confirmed. Closing a table now declines what is
  // waiting, so this only meets orders left over from before; one of them must not stop the rest from being confirmed.
  const onClosedTable =
    waiting.length === 0
      ? []
      : await tx
          .select({ id: orders.id })
          .from(orders)
          .innerJoin(tableSessions, eq(tableSessions.id, orders.tableSessionId))
          .where(
            and(
              inArray(
                orders.id,
                waiting.map((w) => w.id),
              ),
              eq(tableSessions.status, "closed"),
            ),
          );
  const closedIds = new Set(onClosedTable.map((r) => r.id));
  for (const id of closedIds) {
    await transitionOrder(tx, id, "rejected", { ...actor, reason: "The table was closed before this order was confirmed" });
  }

  for (const row of waiting) {
    if (closedIds.has(row.id)) continue;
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

  return waiting.length - closedIds.size;
}

// Register with outlets module
registerWaitingOrdersConfirmer((tx, branchId, actorId) =>
  confirmWaitingOrders(tx, branchId, {
    actorType: "staff",
    actorId,
    reason: "Order confirmation was turned off",
  }),
);
