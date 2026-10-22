import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { invoiceSequences } from "./schema";

/**
 * Returns Indian financial year string (e.g., '2026-27') for a given date (Tech_6.6.2).
 * April 1 to March 31.
 */
export function getFinancialYear(date: Date = new Date()): string {
  const month = date.getMonth(); // 0 = Jan, 3 = Apr, 11 = Dec
  const year = date.getFullYear();
  if (month >= 3) {
    // April onwards -> currentYear - (currentYear + 1) % 100
    const nextYearShort = String((year + 1) % 100).padStart(2, "0");
    return `${year}-${nextYearShort}`;
  } else {
    // Jan to March -> (currentYear - 1) - currentYear % 100
    const prevYear = year - 1;
    const currYearShort = String(year % 100).padStart(2, "0");
    return `${prevYear}-${currYearShort}`;
  }
}

/**
 * Generates the next gapless invoice number for a branch in the current financial year (Tech_6.6.2).
 * Runs inside a database transaction with a row lock to guarantee gapless ordering without race conditions.
 */
export async function nextInvoiceNumber(
  tx: Tx,
  branchId: string,
  organizationId: string,
  date: Date = new Date(),
): Promise<{ invoiceNumber: string; invoiceDate: string; financialYear: string; sequence: number }> {
  const financialYear = getFinancialYear(date);
  const invoiceDate = date.toISOString().split("T")[0]!;

  const [existing] = await tx
    .select()
    .from(invoiceSequences)
    .where(
      and(
        eq(invoiceSequences.branchId, branchId),
        eq(invoiceSequences.financialYear, financialYear),
      ),
    )
    .for("update");

  let nextSeq = 1;
  const now = new Date();

  if (existing) {
    nextSeq = existing.lastSequence + 1;
    await tx
      .update(invoiceSequences)
      .set({
        lastSequence: nextSeq,
        updatedAt: now,
      })
      .where(
        and(
          eq(invoiceSequences.branchId, branchId),
          eq(invoiceSequences.financialYear, financialYear),
        ),
      );
  } else {
    await tx.insert(invoiceSequences).values({
      branchId,
      organizationId,
      financialYear,
      lastSequence: 1,
      createdAt: now,
      updatedAt: now,
    });
    nextSeq = 1;
  }

  const padded = String(nextSeq).padStart(5, "0");
  const invoiceNumber = `INV/${financialYear}/${padded}`;

  return {
    invoiceNumber,
    invoiceDate,
    financialYear,
    sequence: nextSeq,
  };
}
