import { and, asc, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { branches } from "@/modules/tenancy/schema";
import { currentBusinessDate } from "@/modules/tenancy";
import { invoiceSequences } from "./schema";

/**
 * Returns the Indian financial year string (for example '2026-27') for a business date or a date
 * (Tech_6.6.2). April 1 to March 31. A `YYYY-MM-DD` string is read as written, so the answer never
 * depends on the server's time zone.
 */
export function getFinancialYear(date: Date | string = new Date()): string {
  let year: number;
  let month: number; // 0 = Jan, 3 = Apr, 11 = Dec
  if (typeof date === "string") {
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
    if (!m) throw new RangeError(`Expected YYYY-MM-DD, got ${date}`);
    year = Number(m[1]);
    month = Number(m[2]) - 1;
  } else {
    year = date.getUTCFullYear();
    month = date.getUTCMonth();
  }
  if (month >= 3) {
    return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, "0")}`;
}

/**
 * The outlet's number among the restaurant's outlets, oldest first: B1, B2, ... It is part of the
 * invoice number because one GSTIN covers every outlet of a restaurant, so two outlets must never
 * print the same number (braindump A59).
 */
async function outletCode(tx: Tx, branchId: string, organizationId: string): Promise<string> {
  const rows = await tx
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.organizationId, organizationId))
    .orderBy(asc(branches.createdAt), asc(branches.id));
  const index = rows.findIndex((r) => r.id === branchId);
  return `B${index >= 0 ? index + 1 : rows.length + 1}`;
}

/**
 * Generates the next gapless invoice number for an outlet in the current financial year (Tech_6.6.2).
 * Runs inside the payment transaction with a row lock, so numbers never repeat or skip. The date
 * and financial year come from the outlet's business day, not from the server clock.
 */
export async function nextInvoiceNumber(
  tx: Tx,
  branchId: string,
  organizationId: string,
  at: Date = new Date(),
): Promise<{ invoiceNumber: string; invoiceDate: string; financialYear: string; sequence: number }> {
  const invoiceDate = await currentBusinessDate(tx, branchId, at);
  const financialYear = getFinancialYear(invoiceDate);
  const now = new Date();

  // Create the row for a new financial year if it is missing. Two payments arriving together for
  // the first invoice of a year both try this, so a conflict is fine; the lock below orders them.
  await tx
    .insert(invoiceSequences)
    .values({ branchId, organizationId, financialYear, lastSequence: 0, createdAt: now, updatedAt: now })
    .onConflictDoNothing();

  const [row] = await tx
    .select()
    .from(invoiceSequences)
    .where(
      and(
        eq(invoiceSequences.branchId, branchId),
        eq(invoiceSequences.financialYear, financialYear),
      ),
    )
    .for("update");
  if (!row) throw new Error("Invoice sequence row is missing");

  const sequence = row.lastSequence + 1;
  await tx
    .update(invoiceSequences)
    .set({ lastSequence: sequence, updatedAt: now })
    .where(
      and(
        eq(invoiceSequences.branchId, branchId),
        eq(invoiceSequences.financialYear, financialYear),
      ),
    );

  const code = await outletCode(tx, branchId, organizationId);
  const invoiceNumber = `INV/${code}/${financialYear}/${String(sequence).padStart(5, "0")}`;
  return { invoiceNumber, invoiceDate, financialYear, sequence };
}
