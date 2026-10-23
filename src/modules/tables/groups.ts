/**
 * "5 tables with 4 seats, then 6 tables with 6 seats" (PRD_2.4, the Tables step of setup). Pure, so the setup form and the
 * server share one set of limits and one way of numbering. No database access.
 */
export const MAX_BULK_TABLES = 200;
export const MAX_SEATS = 100;
export const MAX_GROUPS = 20;

/** What a person typed for one row. Blank entries stay as empty text so a half-filled row is not read as zero. */
export type TableGroupDraft = { count: string; seats: string; area: string };

function whole(value: string): number | null {
  const v = value.trim();
  return /^\d+$/.test(v) ? Number(v) : null;
}

/**
 * Orders table labels the way a person counts: "Table 2" before "Table 10". A plain text sort (which is what the database
 * does) would put "Table 10" before "Table 2". Ties fall back to a plain comparison so the order is always stable.
 */
export function compareTableLabels(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }) || (a < b ? -1 : a > b ? 1 : 0);
}

export type GroupSummary = {
  tables: number;
  seats: number;
  /** For each row, the numbers its tables get, or null while the row is incomplete. Numbering runs straight through. */
  ranges: Array<{ from: number; to: number } | null>;
};

/** Totals for the line under the rows ("11 tables, 56 seats") and the "Table 1 to 5" hint on each row. */
export function summarizeGroups(rows: ReadonlyArray<Pick<TableGroupDraft, "count" | "seats">>): GroupSummary {
  let tables = 0;
  let seats = 0;
  const ranges: GroupSummary["ranges"] = [];
  for (const row of rows) {
    const count = whole(row.count);
    const each = whole(row.seats);
    if (count === null || count < 1) {
      ranges.push(null);
      continue;
    }
    ranges.push({ from: tables + 1, to: tables + count });
    tables += count;
    if (each !== null) seats += count * each;
  }
  return { tables, seats, ranges };
}

export function describeTotals({ tables, seats }: Pick<GroupSummary, "tables" | "seats">): string {
  const t = `${tables} ${tables === 1 ? "table" : "tables"}`;
  return `${t}, ${seats} ${seats === 1 ? "seat" : "seats"}`;
}

export type TableGroup = { count: number; seats: number; area: string };

/**
 * Turns the rows into numbers, or says which row is wrong in plain words. Rows that are completely blank are dropped, so an
 * empty extra row does no harm.
 */
export function readTableGroups(rows: ReadonlyArray<TableGroupDraft>): { groups: TableGroup[] } | { error: string } {
  const groups: TableGroup[] = [];
  const filled = rows.filter((r) => r.count.trim() !== "" || r.seats.trim() !== "" || r.area.trim() !== "");
  if (filled.length === 0) return { error: "Enter how many tables you have." };
  if (filled.length > MAX_GROUPS) return { error: `You can add up to ${MAX_GROUPS} sizes at a time.` };
  for (const [i, row] of filled.entries()) {
    const where = filled.length > 1 ? ` in row ${i + 1}` : "";
    const count = whole(row.count);
    if (count === null || count < 1) return { error: `Enter how many tables${where}, as a whole number.` };
    const seats = row.seats.trim() === "" ? 4 : whole(row.seats);
    if (seats === null || seats < 1 || seats > MAX_SEATS) return { error: `Seats${where} must be a number from 1 to ${MAX_SEATS}.` };
    groups.push({ count, seats, area: row.area.trim() });
  }
  const total = groups.reduce((sum, g) => sum + g.count, 0);
  if (total > MAX_BULK_TABLES) return { error: `You can add up to ${MAX_BULK_TABLES} tables at a time. You entered ${total}.` };
  return { groups };
}
