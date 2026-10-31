import { and, asc, eq, sql } from "drizzle-orm";
import { withScope } from "@/lib/db/scope";
import { orders } from "./schema";
import { transitionOrder } from "./transition";

/**
 * What the guest is told when nobody answered their order. Shown on their orders screen as "The restaurant said: ...".
 */
export const ORDER_TIMEOUT_MESSAGE =
  "Nobody could confirm your order in time, so it was not sent to the kitchen. Please ask a member of staff or order again.";

/** An order that nobody confirmed is declined once it has waited this many times the outlet's alert time (issue #57). */
export const ORDER_TIMEOUT_FACTOR = 2;

/**
 * Declines orders that have waited too long for confirmation. The inbox shows a Late flag once an order has waited the
 * outlet's alert time; if nobody has acted after twice that time, the order is declined with a message the guest sees. A
 * waiting order otherwise stays for ever and stops the table from being paid and closed. Nothing is sent to the kitchen, so
 * nothing is wasted. Each order is handled in its own transaction and only if it is still waiting, so staff confirming at the
 * same moment win. Safe to repeat.
 */
export async function declineExpiredOrders(now: Date = new Date()): Promise<{ checked: number; declined: number }> {
  let checked = 0;
  let declined = 0;
  const seen = new Set<string>();
  for (let page = 0; page < 50; page += 1) {
    const candidates = await withScope({ system: true }, (tx) =>
      tx
        .select({ id: orders.id, organizationId: orders.organizationId, branchId: orders.branchId })
        .from(orders)
        .where(
          and(
            eq(orders.status, "pending_confirmation"),
            sql`${orders.placedAt} + (${orders.confirmationTimeoutMinutes} * ${ORDER_TIMEOUT_FACTOR} * interval '1 minute') <= ${now.toISOString()}::timestamptz`,
          ),
        )
        .orderBy(asc(orders.placedAt))
        .limit(200),
    );
    const fresh = candidates.filter((c) => !seen.has(c.id));
    if (fresh.length === 0) break;
    checked += fresh.length;
    for (const c of fresh) {
      seen.add(c.id);
      const done = await withScope({ orgId: c.organizationId, branchIds: [c.branchId] }, async (tx) => {
        const [current] = await tx
          .select({ status: orders.status })
          .from(orders)
          .where(eq(orders.id, c.id))
          .for("update")
          .limit(1);
        if (current?.status !== "pending_confirmation") return false;
        await transitionOrder(tx, c.id, "rejected", { actorType: "system", reason: ORDER_TIMEOUT_MESSAGE });
        return true;
      });
      if (done) declined += 1;
    }
    if (candidates.length < 200) break;
  }
  return { checked, declined };
}
