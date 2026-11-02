import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { counters, type CounterKind } from "./schema";

type CounterScope = {
  kind: CounterKind;
  /** Empty for numbers that belong to no restaurant (Kaleva's own invoices). */
  organizationId?: string | null;
  branchId?: string | null;
  /** The business date or financial year the number restarts for. */
  period?: string;
};

/** The one string a counter is found by. The data migration builds the same string in SQL, so do not change its shape. */
export function counterKey(scope: CounterScope): string {
  return `${scope.kind}:${scope.organizationId ?? "-"}:${scope.branchId ?? "-"}:${scope.period ?? ""}`;
}

function rowFor(scope: CounterScope, value: number) {
  return {
    key: counterKey(scope),
    organizationId: scope.organizationId ?? null,
    branchId: scope.branchId ?? null,
    kind: scope.kind,
    period: scope.period ?? "",
    value,
  };
}

/** Hands out the next number. One upsert, so it holds the row until the transaction ends and nobody else gets the same number. */
export async function nextCounterValue(tx: Tx, scope: CounterScope): Promise<number> {
  const [row] = await tx
    .insert(counters)
    .values(rowFor(scope, 1))
    .onConflictDoUpdate({ target: counters.key, set: { value: sql`${counters.value} + 1`, updatedAt: new Date() } })
    .returning({ value: counters.value });
  if (!row) throw new Error("Counter returned no row");
  return row.value;
}

/** Takes the counter's row lock and returns where it stands, without moving it. Pair with `setCounterValue`. */
export async function lockCounterValue(tx: Tx, scope: CounterScope): Promise<number> {
  const [row] = await tx
    .insert(counters)
    .values(rowFor(scope, 0))
    .onConflictDoUpdate({ target: counters.key, set: { value: sql`${counters.value}` } })
    .returning({ value: counters.value });
  if (!row) throw new Error("Counter returned no row");
  return row.value;
}

export async function setCounterValue(tx: Tx, scope: CounterScope, value: number): Promise<void> {
  await tx.update(counters).set({ value, updatedAt: new Date() }).where(sql`${counters.key} = ${counterKey(scope)}`);
}
