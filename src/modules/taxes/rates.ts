export type RateRow = { name: string; rateBp: number; validFrom: string };

/** The rate with this name that was in force on a business date (YYYY-MM-DD), or null. */
export function effectiveRate(rows: readonly RateRow[], name: string, onDate: string): RateRow | null {
  let best: RateRow | null = null;
  for (const r of rows) {
    if (r.name !== name || r.validFrom > onDate) continue;
    if (!best || r.validFrom > best.validFrom) best = r;
  }
  return best;
}

/** Current rows grouped by name, each showing the rate in force today. */
export function currentRates(rows: readonly RateRow[], today: string): RateRow[] {
  const names = [...new Set(rows.map((r) => r.name))];
  return names.map((n) => effectiveRate(rows, n, today)).filter((r): r is RateRow => r !== null);
}
