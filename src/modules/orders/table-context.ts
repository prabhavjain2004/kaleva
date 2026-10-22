import { serverEnv } from "@/lib/env";
import { isUuid } from "@/lib/id";
import { signValue, verifyValue } from "@/lib/signed";

/**
 * The table context (Tech_4.4.2): where a customer is sitting, as a signed claim in a short-lived cookie. It proves nothing
 * about who the person is (HLD_4.4.1). It names an organisation, an outlet and a table; every order still re-checks the
 * database, so a stale cookie can at worst reach a table that is still valid right now.
 */
export const TABLE_COOKIE = "kaleva_table";
/** Long enough for a meal, short enough that a forgotten phone does not keep ordering for days. */
export const TABLE_CONTEXT_TTL_MS = 6 * 60 * 60 * 1000;

export type TableContext = {
  organizationId: string;
  branchId: string;
  tableId: string;
  /** Set when a signed-in member of staff opened the table to place a test order (Tech_4.7.6). */
  test: boolean;
};

function secret(): string {
  const value = serverEnv().DATA_ENCRYPTION_KEY;
  if (!value || value.length < 32) {
    throw new Error("DATA_ENCRYPTION_KEY is missing or too short. Run `pnpm secrets:generate`.");
  }
  return value;
}

export function issueTableContext(ctx: TableContext): string {
  return signValue(
    { o: ctx.organizationId, b: ctx.branchId, t: ctx.tableId, x: ctx.test ? 1 : 0 },
    secret(),
    "table-context",
    TABLE_CONTEXT_TTL_MS,
  );
}

export function readTableContext(value: string | undefined | null): TableContext | null {
  const parsed = verifyValue<{ o: string; b: string; t: string; x: number }>(
    value,
    secret(),
    "table-context",
  );
  if (!parsed || !isUuid(parsed.o) || !isUuid(parsed.b) || !isUuid(parsed.t)) return null;
  return { organizationId: parsed.o, branchId: parsed.b, tableId: parsed.t, test: parsed.x === 1 };
}
