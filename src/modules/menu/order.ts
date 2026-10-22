import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import { AppError } from "@/lib/errors";

/** Sort values are spaced so a single insert between two rows never needs a rewrite of the others. */
export const ORDER_STEP = 10;

/** The highest sort value in a column, or one step below zero when there are no rows (so the first row gets 0). */
export function maxOrder(column: AnyColumn): SQL<number> {
  return sql<number>`coalesce(max(${column}), ${sql.raw(String(-ORDER_STEP))})::int`;
}

/**
 * A reorder must name exactly the rows that are there: no extras (which could belong to someone else)
 * and none missing (which would silently keep an old position).
 */
export function assertSameSet(
  ordered: readonly string[],
  existing: readonly string[],
  what: string,
): void {
  const a = new Set(ordered);
  if (a.size !== ordered.length) {
    throw AppError.validation(`Each ${what} can appear once in the new order.`);
  }
  if (ordered.length !== existing.length || existing.some((id) => !a.has(id))) {
    throw AppError.conflict(`The list changed while you were reordering. Reload and try again.`);
  }
}

export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}
