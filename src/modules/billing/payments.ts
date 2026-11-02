import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible, currentBusinessDate } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { orders, tableSessions } from "@/modules/orders/schema";
import { resolveOpenBusinessDate } from "./day-lock";
import { markNeedsCleaningTx } from "@/modules/tables/cleaning";
import { nextInvoiceNumber } from "./invoice";
import { waitingOrdersMessage } from "./waiting-orders-message";
import { billLines, bills, payments, type PaymentMethod } from "./schema";
import {
  addLateOrdersToFrozenBillTx,
  ensureBillTx,
  hasOrdersMissingFromBill,
  recalculateBillTx,
} from "./service";

export type RecordPaymentInput = {
  method: PaymentMethod;
  amountPaise: number;
  tenderedPaise?: number;
  reference?: string;
  idempotencyKey: string;
  businessDate?: string;
};

export type PaymentResult = {
  paymentId: string;
  billId: string;
  amountPaise: number;
  changePaise: number;
  duePaise: number;
  billStatus: string;
  invoiceNumber: string | null;
  sessionClosed: boolean;
};

/**
 * Payment provider interface (Tech_6.4.4).
 * Manual and online payments share the same underlying bill settlement contract.
 */
export interface PaymentProvider {
  name: string;
  record(
    tx: Tx,
    ctx: TenantContext,
    billId: string,
    input: RecordPaymentInput,
  ): Promise<PaymentResult>;
}

/**
 * Records a payment tender against a bill with concurrency lock, idempotency, and full settlement close (Tech_6.4, Tech_6.5).
 */
export const recordPayment = defineService(
  "billing.recordPayment",
  async (ctx: TenantContext, billId: string, input: RecordPaymentInput): Promise<PaymentResult> => {
    if (!can(ctx, "payments.record")) {
      throw AppError.forbidden("You do not have permission to record payments.");
    }

    if (!input.idempotencyKey?.trim()) {
      throw AppError.validation("Idempotency key is required.", {
        idempotencyKey: ["Key is required."],
      });
    }

    if (!input.amountPaise || input.amountPaise <= 0) {
      throw AppError.validation("Payment amount must be greater than zero.", {
        amount: ["Enter a valid payment amount."],
      });
    }

    return forTenant(ctx, (tx: Tx) =>
      recordPaymentTx(tx, { type: "staff", userId: ctx.userId }, billId, input),
    );
  },
);

export type CollectPayment = {
  method: Exclude<PaymentMethod, "online">;
  /** Cash handed over, in paise. Only used for cash, to work out the change. */
  tenderedPaise?: number;
};

/**
 * Collects everything still due on one session's bill in a single step, for the counter where the guest pays when they pick up
 * (counter-service.md D7). Makes the bill if there is none, records the payment, and so closes the session and gives the invoice
 * number, exactly as a payment at the billing desk does. The method is recorded as "other" unless the person said how the guest
 * paid, and cash change is worked out from what was handed over. Returns null when nothing is due (an order of zero rupees), so
 * the caller can close the session itself. The permission check is the caller's.
 */
export async function collectSessionBillTx(
  tx: Tx,
  actor: PaymentActor,
  sessionId: string,
  how: CollectPayment = { method: "other" },
): Promise<{ billId: string; paidPaise: number; invoiceNumber: string | null } | null> {
  const billId = await ensureBillTx(tx, sessionId);
  const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
  if (!bill) throw AppError.notFound("Bill not found.");
  if (bill.status === "paid") {
    return { billId, paidPaise: bill.paidPaise, invoiceNumber: bill.invoiceNumber };
  }
  if (bill.duePaise <= 0) return null;
  const result = await recordPaymentTx(tx, actor, billId, {
    method: how.method,
    amountPaise: bill.duePaise,
    ...(how.method === "cash" && how.tenderedPaise ? { tenderedPaise: how.tenderedPaise } : {}),
    reference: "Collected at the counter",
    idempotencyKey: `counter-collect:${sessionId}`,
  });
  return { billId, paidPaise: result.amountPaise, invoiceNumber: result.invoiceNumber };
}

/** Who is recording a payment: a person at the desk, or the system confirming an online payment. */
export type PaymentActor = { type: "staff"; userId: string } | { type: "system" };

/**
 * Records a payment inside the caller's transaction (Tech_6.4.1, Tech_6.4.2, Tech_6.5.1). Locks the
 * bill, ignores a repeat of the same idempotency key, refuses overpayment, closes the table when the
 * bill is paid in full and assigns the gapless invoice number. The permission check is the caller's:
 * a person goes through `recordPayment`, a verified gateway webhook through `recordOnlinePayment`.
 */
export async function recordPaymentTx(
  tx: Tx,
  actor: PaymentActor,
  billId: string,
  input: RecordPaymentInput,
): Promise<PaymentResult> {
  const actorId = actor.type === "staff" ? actor.userId : null;
  {
    // 1. Lock bill row
    let [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");

    if (!bill) throw AppError.notFound("Bill not found.");
    await assertBranchVisible(tx, bill.branchId);

    if (bill.status === "void") {
      throw AppError.rule("Cannot record payment for a voided bill.");
    }

    // Check idempotency: if already processed with this key for this org
    const [existingPayment] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, bill.organizationId),
          eq(payments.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);

    if (existingPayment) {
      // The key is the guest's or cashier's proof that this is a retry of one payment. On another bill it is not a retry, and
      // answering "done" would tell the cashier a payment was recorded when nothing was (issue #60).
      if (existingPayment.billId !== bill.id) {
        throw AppError.conflict("This payment reference was already used on another bill. Try the payment again.");
      }
      return {
        paymentId: existingPayment.id,
        billId: bill.id,
        amountPaise: existingPayment.amountPaise,
        changePaise: existingPayment.changePaise ?? 0,
        duePaise: bill.duePaise,
        billStatus: bill.status,
        invoiceNumber: bill.invoiceNumber,
        sessionClosed: bill.status === "paid",
      };
    }

    // Hold the table's session until this payment ends. Taking an order for the table needs a shared lock on the same row (see
    // insertOrder), so no order can slip in between the totals read below and the moment the table is closed (issue #32).
    const [session] = await tx
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.id, bill.tableSessionId))
      .for("update")
      .limit(1);

    // Work the bill out again now. The cashier pays what is owed at this moment, not what was on the screen when the bill was
    // opened, so an order placed in between is on the bill rather than settled for free. A bill that already has a payment is
    // frozen, so its lines stay as they are, except that an order left off it is added (issue #31).
    if (bill.status !== "paid") {
      await recalculateBillTx(tx, bill.id);
      await addLateOrdersToFrozenBillTx(tx, bill);
      const [fresh] = await tx.select().from(bills).where(eq(bills.id, bill.id)).limit(1);
      if (!fresh) throw AppError.notFound("Bill not found.");
      bill = fresh;
    }

    if (bill.status === "paid" || bill.duePaise === 0) {
      throw AppError.rule("This bill is already fully paid.");
    }

    // A closed table cannot take a payment: it would close the table a second time and overwrite why it was really closed
    // (issue #60). Staff reopen the table first if it was closed by mistake.
    if (session?.status === "closed") {
      throw AppError.rule("This table is already closed, so a payment cannot be recorded on it.");
    }

    // Check overpayment (Tech_6.4.2)
    if (input.amountPaise > bill.duePaise) {
      throw AppError.rule(
        `Payment amount (₹${(input.amountPaise / 100).toFixed(2)}) cannot exceed the amount due (₹${(bill.duePaise / 100).toFixed(2)}).`,
      );
    }

    const now = new Date();
    // A closed business day takes no more money (issue #48). A verified online payment cannot be refused, so it moves to the next open day.
    const { businessDate, movedFrom } = await resolveOpenBusinessDate(
      tx,
      { type: actor.type },
      bill.branchId,
      input.businessDate ?? (await currentBusinessDate(tx, bill.branchId, now)),
      "payment",
    );

    // Cash change calculation
    let changePaise = 0;
    if (input.method === "cash" && input.tenderedPaise) {
      changePaise = Math.max(0, input.tenderedPaise - input.amountPaise);
    }

    // First payment freezes the bill (Tech_6.2.2)
    const frozenAt = bill.frozenAt ?? now;

    // 2. Insert payment
    const [payment] = await tx
      .insert(payments)
      .values({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        method: input.method,
        amountPaise: input.amountPaise,
        tenderedPaise: input.tenderedPaise ?? null,
        changePaise: changePaise > 0 ? changePaise : null,
        reference: input.reference?.trim() || null,
        status: "completed",
        idempotencyKey: input.idempotencyKey.trim(),
        recordedById: actorId,
        businessDate,
        isTest: bill.isTest,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    // 3. Update bill totals
    const newPaidPaise = bill.paidPaise + input.amountPaise;
    const newDuePaise = Math.max(0, bill.totalPaise - newPaidPaise + bill.refundedPaise);

    const newStatus = newDuePaise === 0 ? "paid" : "partially_paid";
    let invoiceNumber = bill.invoiceNumber;
    let invoiceDate = bill.invoiceDate;
    let sessionClosed = false;

    // 4. If fully paid: assign gapless invoice sequence and close session (Tech_6.5.1, Tech_6.6.2)
    if (newDuePaise === 0) {
      // Check if any order is still pending_confirmation (UX_6.2.3, Tech_6.5.1)
      const pendingOrders = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.tableSessionId, bill.tableSessionId),
            eq(orders.status, "pending_confirmation"),
          ),
        );

      if (pendingOrders.length > 0) {
        throw AppError.rule(waitingOrdersMessage(pendingOrders.length));
      }

      // Every order that should be charged is on the bill by now. If one is not, refuse to close the table rather than settle
      // food that was never billed (issue #31). The locks above mean this cannot happen; the check is the safety net.
      if (await hasOrdersMissingFromBill(tx, bill)) {
        throw AppError.conflict(
          "An order was added to this table while you were paying. Open the bill again to see the new total.",
        );
      }

      // Assign gapless invoice number if not already assigned. A practice bill takes none: a real number would leave a fake invoice
      // in the series the accountant files (issue #49).
      if (!invoiceNumber && !bill.isTest) {
        const inv = await nextInvoiceNumber(tx, bill.branchId, bill.organizationId, now);
        invoiceNumber = inv.invoiceNumber;
        invoiceDate = inv.invoiceDate;
      }

      // Close table session with close_reason = 'paid'
      await tx
        .update(tableSessions)
        .set({
          status: "closed",
          closeReason: "paid",
          closedAt: now,
          closedBy: actorId,
          updatedAt: now,
        })
        .where(eq(tableSessions.id, bill.tableSessionId));

      sessionClosed = true;
      const [closedSession] = await tx
        .select({ tableId: tableSessions.tableId, solo: tableSessions.solo })
        .from(tableSessions)
        .where(eq(tableSessions.id, bill.tableSessionId))
        .limit(1);
      if (closedSession && !closedSession.solo) await markNeedsCleaningTx(tx, closedSession.tableId, now);

      // Settle the active orders that are on this bill, and only those.
      const billed = await tx
        .selectDistinct({ orderId: billLines.orderId })
        .from(billLines)
        .where(eq(billLines.billId, bill.id));
      if (billed.length > 0) {
        await tx
          .update(orders)
          .set({
            status: "settled",
            statusChangedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(orders.tableSessionId, bill.tableSessionId),
              inArray(
                orders.id,
                billed.map((b) => b.orderId),
              ),
              inArray(orders.status, ["confirmed", "in_preparation", "ready", "served"]),
            ),
          );
      }

      await emitEvent(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        type: "bill.paid",
        aggregateType: "bill",
        aggregateId: bill.id,
        payload: {
          billId: bill.id,
          sessionId: bill.tableSessionId,
          invoiceNumber,
          totalPaise: bill.totalPaise,
        },
      });

      await emitEvent(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        type: "session.closed",
        aggregateType: "session",
        aggregateId: bill.tableSessionId,
        payload: {
          sessionId: bill.tableSessionId,
          reason: "paid",
        },
      });
    } else if (session?.status === "open") {
      // Part of the bill is paid, so phones stop adding orders to this table until staff open it again (issue #32). Without
      // this, a guest could order after the cashier started taking payment.
      await tx
        .update(tableSessions)
        .set({ status: "bill_requested", updatedAt: now })
        .where(eq(tableSessions.id, bill.tableSessionId));
      await emitEvent(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        type: "session.bill_requested",
        aggregateType: "table_session",
        aggregateId: bill.tableSessionId,
        payload: { sessionId: bill.tableSessionId, tableId: session.tableId },
      });
    }

    await tx
      .update(bills)
      .set({
        paidPaise: newPaidPaise,
        duePaise: newDuePaise,
        status: newStatus,
        frozenAt,
        paidAt: newStatus === "paid" ? now : null,
        invoiceNumber,
        invoiceDate,
        updatedAt: now,
      })
      .where(eq(bills.id, bill.id));

    await audit(tx, {
      organizationId: bill.organizationId,
      branchId: bill.branchId,
      actor: actorId ? { type: "staff", id: actorId } : { type: "system" },
      action: "payment.recorded",
      entity: { type: "payment", id: payment!.id },
      after: {
        billId: bill.id,
        method: input.method,
        amountPaise: input.amountPaise,
        changePaise,
        duePaise: newDuePaise,
        invoiceNumber,
        businessDate,
        ...(movedFrom ? { movedFromBusinessDate: movedFrom } : {}),
      },
    });

    return {
      paymentId: payment!.id,
      billId: bill.id,
      amountPaise: input.amountPaise,
      changePaise,
      duePaise: newDuePaise,
      billStatus: newStatus,
      invoiceNumber,
      sessionClosed,
    };
  }
}
