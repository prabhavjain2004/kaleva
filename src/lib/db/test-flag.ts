import { eq, type SQL } from "drizzle-orm";
import { boolean, type AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * Test data (Tech_2.7.2). Orders and table sessions carry `is_test`. A test order placed from the onboarding flow is
 * excluded from reports, billing totals and inventory, and shown labelled "Test" everywhere. Tables that hold such rows
 * declare the column with `isTestColumn()` and every report, total and stock query adds `excludeTestRows(column)`.
 */
export function isTestColumn() {
  return boolean("is_test").notNull().default(false);
}

/** The condition that keeps real rows only. Use it in every report, billing total and inventory query. */
export function excludeTestRows(column: AnyPgColumn): SQL {
  return eq(column, false);
}
