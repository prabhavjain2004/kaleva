import { and, asc, eq, notInArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { PricedCart, PricingSettings } from "@/modules/pricing";
import { orders } from "./schema";

/**
 * A table's visit is priced on one set of tax and service-charge terms: the ones its first order was placed under. If an Admin
 * changes the tax mode or the service charge while the table is still open, a later order at that table keeps the old terms, so
 * every order at the table, and the bill made from them, agree with what the guests were shown. The next visit gets the new
 * terms. The bill reads the same terms in `recalculateBillTx` (billing/service.ts), so keep the two in step.
 */
export type SessionPricing = Pick<
  PricingSettings,
  "pricesIncludeTax" | "serviceChargeBps" | "serviceChargeTaxable"
>;

/** The terms the session's first order (one that was not declined or cancelled) was placed under, or null for a new session. */
export async function readSessionPricing(
  tx: Tx,
  sessionId: string,
): Promise<SessionPricing | null> {
  const [first] = await tx
    .select({
      pricesIncludeTax: orders.pricesIncludeTax,
      serviceChargeBps: orders.serviceChargeBps,
      serviceChargeTaxable: orders.serviceChargeTaxable,
    })
    .from(orders)
    .where(
      and(
        eq(orders.tableSessionId, sessionId),
        notInArray(orders.status, ["rejected", "cancelled"]),
      ),
    )
    .orderBy(asc(orders.placedAt), asc(orders.orderNumber))
    .limit(1);
  return first ?? null;
}

/**
 * Returns the cart priced under the session's terms. When the session has no earlier order, or its terms match the outlet's
 * current ones, the cart that was already priced is returned untouched. Otherwise it is priced again under the session's terms.
 */
export async function priceUnderSessionTerms(
  tx: Tx,
  sessionId: string,
  current: PricingSettings,
  priced: PricedCart,
  reprice: (settings: PricingSettings) => PricedCart,
): Promise<{ pricing: PricingSettings; priced: PricedCart }> {
  const carried = await readSessionPricing(tx, sessionId);
  if (
    !carried ||
    (carried.pricesIncludeTax === current.pricesIncludeTax &&
      carried.serviceChargeBps === current.serviceChargeBps &&
      carried.serviceChargeTaxable === current.serviceChargeTaxable)
  ) {
    return { pricing: current, priced };
  }
  const pricing: PricingSettings = { ...current, ...carried };
  const again = reprice(pricing);
  if (!again.ok) {
    throw new AppError(
      "rule_violation",
      again.issues[0]?.message ?? "Some items in this order need attention.",
      { details: { reason: "cart_issues", issues: again.issues } },
    );
  }
  return { pricing, priced: again };
}
