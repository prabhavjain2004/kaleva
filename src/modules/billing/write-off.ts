import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { emitEvent } from "@/lib/outbox";
import { audit } from "@/modules/audit";
import { assertBranchVisible, currentBusinessDate } from "@/modules/tenancy";
import { resolveOpenBusinessDate } from "./day-lock";
import { nextInvoiceNumber } from "./invoice";
import { bills } from "./schema";
import { recalculateBillTx } from "./service";

export type WriteOffResult = {
  /** What the restaurant gave up. Zero when the bill was already settled or had nothing on it. */
  writtenOffPaise: number;
  /** What the guest paid more than the bill now comes to, after orders were cancelled. Staff owe it back. */
  refundDuePaise: number;
  billStatus: "paid" | "void" | "unchanged";
  invoiceNumber: string | null;
};

/**
 * Settles the bill of a table that staff are closing (issue #55). Orders that were not served have already been cancelled, so
 * the bill is worked out again from what is left, and then:
 * - nothing billable and nothing paid: the bill is voided;
 * - something is still owing: that amount is written off. The bill becomes paid, with the amount and the reason on it, and takes
 *   its invoice number, because the food was served and the sale happened. The restaurant's loss is shown on its own in the
 *   daily close and the reports, not hidden inside a discount;
 * - nothing is owing (the guest paid for what was served): the bill becomes paid.
 * The caller holds the bill row and the table's session, so a payment cannot arrive in the middle. A closed business day takes no
 * write-off, for the same reason it takes no payment.
 */
export async function writeOffBillTx(
  tx: Tx,
  actor: { userId: string | undefined },
  billId: string,
  reason: string,
): Promise<WriteOffResult> {
  const [locked] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
  if (!locked) throw AppError.notFound("Bill not found.");
  await assertBranchVisible(tx, locked.branchId);
  if (locked.status === "void") {
    return { writtenOffPaise: 0, refundDuePaise: 0, billStatus: "unchanged", invoiceNumber: locked.invoiceNumber };
  }
  if (locked.status === "paid") {
    return { writtenOffPaise: 0, refundDuePaise: 0, billStatus: "unchanged", invoiceNumber: locked.invoiceNumber };
  }

  // Cancelled orders drop off the bill, even when a payment has frozen it.
  await recalculateBillTx(tx, billId, { force: true });
  const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
  if (!bill) throw AppError.notFound("Bill not found.");

  const now = new Date();

  if (bill.totalPaise === 0 && bill.paidPaise - bill.refundedPaise <= 0) {
    await tx
      .update(bills)
      .set({
        status: "void",
        voidedAt: now,
        voidedReason: `Table closed with nothing to charge: ${reason}`,
        voidedBy: actor.userId ?? null,
        duePaise: 0,
        updatedAt: now,
      })
      .where(eq(bills.id, billId));
    await audit(tx, {
      organizationId: bill.organizationId,
      branchId: bill.branchId,
      actor: { type: "staff", id: actor.userId },
      action: "bill.voided",
      entity: { type: "bill", id: bill.id },
      after: { reason: `Table closed with nothing to charge: ${reason}` },
    });
    return { writtenOffPaise: 0, refundDuePaise: 0, billStatus: "void", invoiceNumber: null };
  }

  const owedPaise = Math.max(0, bill.totalPaise - (bill.paidPaise - bill.refundedPaise));
  const refundDuePaise = Math.max(0, bill.paidPaise - bill.refundedPaise - bill.totalPaise);

  // A write-off changes the sales of a business day, so a closed day takes none.
  const { businessDate } = await resolveOpenBusinessDate(
    tx,
    { type: "staff" },
    bill.branchId,
    await currentBusinessDate(tx, bill.branchId, now),
    "write-off",
  );

  // A practice bill takes no invoice number (issue #49).
  let invoiceNumber = bill.invoiceNumber;
  let invoiceDate = bill.invoiceDate;
  if (!invoiceNumber && !bill.isTest) {
    const inv = await nextInvoiceNumber(tx, bill.branchId, bill.organizationId, now);
    invoiceNumber = inv.invoiceNumber;
    invoiceDate = inv.invoiceDate;
  }

  await tx
    .update(bills)
    .set({
      status: "paid",
      duePaise: 0,
      writtenOffPaise: owedPaise,
      writtenOffReason: owedPaise > 0 ? reason : null,
      frozenAt: bill.frozenAt ?? now,
      paidAt: now,
      invoiceNumber,
      invoiceDate,
      updatedAt: now,
    })
    .where(eq(bills.id, billId));

  await audit(tx, {
    organizationId: bill.organizationId,
    branchId: bill.branchId,
    actor: { type: "staff", id: actor.userId },
    action: owedPaise > 0 ? "bill.written_off" : "bill.settled_on_table_close",
    entity: { type: "bill", id: bill.id },
    after: {
      totalPaise: bill.totalPaise,
      paidPaise: bill.paidPaise,
      writtenOffPaise: owedPaise,
      refundDuePaise,
      reason,
      businessDate,
      invoiceNumber,
    },
  });

  if (owedPaise > 0) {
    await emitEvent(tx, {
      organizationId: bill.organizationId,
      branchId: bill.branchId,
      type: "bill.written_off",
      aggregateType: "bill",
      aggregateId: bill.id,
      payload: { billId: bill.id, writtenOffPaise: owedPaise, reason, businessDate, isTest: bill.isTest },
    });
  }

  return { writtenOffPaise: owedPaise, refundDuePaise, billStatus: "paid", invoiceNumber };
}
