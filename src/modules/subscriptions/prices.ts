import { z } from "zod";
import { PLAN_PRICES_MAX, type PlanPrice } from "./schema";

/**
 * The price list stored on a product (`plans.prices`). It is a small list owned by one product and always read and written
 * with it, so it lives in one JSON column. The database only checks that it is an array of at most 50 entries; this file is the
 * rest of the validation, on every read and every write.
 */
export const planPriceSchema = z.object({
  durationDays: z.number().int().min(1).max(3660),
  /** Per outlet, tax included, in paise. */
  pricePaise: z.number().int().min(0).max(100_000_000),
  active: z.boolean(),
});

/**
 * Reads a stored price list. Fails closed: an entry that is not valid, or that repeats a length already seen, is left out, so it
 * is simply not sold. Sorted by length.
 */
export function readPlanPrices(raw: unknown): PlanPrice[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: PlanPrice[] = [];
  for (const item of raw.slice(0, PLAN_PRICES_MAX)) {
    const parsed = planPriceSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.durationDays)) continue;
    seen.add(parsed.data.durationDays);
    out.push(parsed.data);
  }
  return out.sort((a, b) => a.durationDays - b.durationDays);
}

/** The prices that can be bought right now: the active ones. */
export function activePlanPrices(raw: unknown): PlanPrice[] {
  return readPlanPrices(raw).filter((p) => p.active);
}

/**
 * Returns the list with one length set to a new price, replacing any entry for that length. Throws when a new length
 * would take the list past the limit, so a product can never carry more than `PLAN_PRICES_MAX` prices.
 */
export function withPlanPrice(raw: unknown, next: PlanPrice): PlanPrice[] {
  const valid = planPriceSchema.parse(next);
  const rest = readPlanPrices(raw).filter((p) => p.durationDays !== valid.durationDays);
  if (rest.length + 1 > PLAN_PRICES_MAX) throw new Error(`A product can have at most ${PLAN_PRICES_MAX} prices.`);
  return [...rest, valid].sort((a, b) => a.durationDays - b.durationDays);
}
