import type { StockUnit } from "./schema";

/**
 * Units and their conversions (Tech_9.1.1). Each unit belongs to a family; units in the same family
 * convert exactly. A fixed table is enough for a restaurant (grams to kilograms, millilitres to
 * litres), so there is no `units` table to maintain (braindump A62).
 */
const FAMILY: Record<StockUnit, { family: "mass" | "volume" | "count"; perBase: number }> = {
  g: { family: "mass", perBase: 1 },
  kg: { family: "mass", perBase: 1000 },
  ml: { family: "volume", perBase: 1 },
  l: { family: "volume", perBase: 1000 },
  pcs: { family: "count", perBase: 1 },
};

/** Converts a quantity between two units of the same family, or null when they cannot be compared. */
export function convertQuantity(quantity: number, from: StockUnit, to: StockUnit): number | null {
  const a = FAMILY[from];
  const b = FAMILY[to];
  if (a.family !== b.family) return null;
  return (quantity * a.perBase) / b.perBase;
}

/** Quantities are held as whole thousandths so sums never drift. */
export const toMilli = (quantity: number): number => Math.round(quantity * 1000);
export const fromMilli = (milli: number): number => milli / 1000;
export const milliToDecimal = (milli: number): string => (milli / 1000).toFixed(3);
export const parseMilli = (decimal: string | number | null | undefined): number =>
  Math.round(Number(decimal ?? 0) * 1000);

/** "1.5" not "1.500", "2" not "2.000", for people to read. */
export function formatQuantity(milli: number): string {
  const value = milli / 1000;
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

/**
 * Weighted average cost after a receipt (Tech_9.1.3). When nothing is on hand (or the balance is
 * negative), the new cost is simply the receipt's cost.
 */
export function weightedAverageCost(
  onHandMilli: number,
  currentCostPaise: number,
  receivedMilli: number,
  receivedUnitCostPaise: number,
): number {
  if (receivedMilli <= 0) return currentCostPaise;
  if (onHandMilli <= 0) return receivedUnitCostPaise;
  const total = onHandMilli * currentCostPaise + receivedMilli * receivedUnitCostPaise;
  return Math.round(total / (onHandMilli + receivedMilli));
}
