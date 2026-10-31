import { desc, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible, currentBusinessDate } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { resolveOpenBusinessDate } from "./day-lock";
import { getOnlinePaymentProvider } from "./online";
import { bills, payments, refunds } from "./schema";

export type IssueRefundInput = {
  paymentId?: string;
  amountPaise: number;
  reason: string;
  notes?: string;
  businessDate?: string;
};

export type IssueRefundResult = {
  /** The first refund row. A refund that spans tenders (cash and UPI) has one row per tender: see `refundIds`. */
  refundId: string;
  refundIds: string[];
  billId: string;
  amountPaise: number;
  refundedTotalPaise: number;
};

function rupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

/**
 * Issues a refund against a settled or partially paid bill (Tech_6.7.1, Tech_6.7.2).
 * New rows are added; the original bill data remains untouched.
 *
 * Every refund is paid back through a tender (issue #50). Name the payment to refund it there; the amount may not be more than
 * what is left on that payment after earlier refunds. Name none and the amount is taken from the payments, latest first, one
 * refund row per tender, so the cash drawer and the gateway are always told which money went back.
 *
 * A bill that was paid stays `paid` after a refund and its amount due stays zero: the guest does not owe the money back.
 * What was given back is `refundedPaise`, shown beside the bill and in the reports.
 */
export const issueRefund = defineService(
  "billing.issueRefund",
  async (ctx: TenantContext, billId: string, input: IssueRefundInput): Promise<IssueRefundResult> => {
    if (!can(ctx, "refunds.issue")) {
      throw AppError.forbidden("You do not have permission to issue refunds.");
    }

    if (!input.reason?.trim()) {
      throw AppError.validation("Provide a reason for the refund.", {
        reason: ["Reason is required."],
      });
    }

    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw AppError.validation("Refund amount must be greater than zero.", {
        amount: ["Enter a valid refund amount."],
      });
    }

    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");

      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);

      if (bill.status === "void") {
        throw AppError.rule("Cannot refund a voided bill.");
      }

      const availableToRefund = bill.paidPaise - bill.refundedPaise;
      if (input.amountPaise > availableToRefund) {
        throw AppError.rule(
          `Refund amount (${rupees(input.amountPaise)}) cannot exceed the net collected amount (${rupees(availableToRefund)}).`,
        );
      }

      // What is left to give back on each payment: what it took, less the refunds already made against it.
      const billPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.billId, bill.id))
        .orderBy(desc(payments.createdAt));
      const earlier = await tx.select().from(refunds).where(eq(refunds.billId, bill.id));
      const refundedOn = new Map<string, number>();
      for (const r of earlier) {
        if (r.paymentId) refundedOn.set(r.paymentId, (refundedOn.get(r.paymentId) ?? 0) + r.amountPaise);
      }
      const leftOn = (p: (typeof billPayments)[number]) => p.amountPaise - (refundedOn.get(p.id) ?? 0);

      const parts: { payment: (typeof billPayments)[number]; amountPaise: number }[] = [];
      if (input.paymentId) {
        const payment = billPayments.find((p) => p.id === input.paymentId);
        if (!payment) throw AppError.notFound("Payment tender not found on this bill.");
        if (input.amountPaise > leftOn(payment)) {
          throw AppError.rule(
            `A refund cannot be more than what is left on the payment it is for (${rupees(Math.max(0, leftOn(payment)))}).`,
          );
        }
        parts.push({ payment, amountPaise: input.amountPaise });
      } else {
        let left = input.amountPaise;
        for (const payment of billPayments) {
          if (left === 0) break;
          const take = Math.min(left, Math.max(0, leftOn(payment)));
          if (take > 0) {
            parts.push({ payment, amountPaise: take });
            left -= take;
          }
        }
        // The bill-level cap above makes this unreachable unless the payments and the bill total disagree.
        if (left > 0) {
          throw AppError.rule("This refund cannot be matched to the payments taken on the bill.");
        }
      }

      const now = new Date();
      // A refund is counted on the day it is paid out, whatever day the payment was on, and a closed day takes none (issue #48).
      const { businessDate } = await resolveOpenBusinessDate(
        tx,
        { type: "staff" },
        bill.branchId,
        input.businessDate ?? (await currentBusinessDate(tx, bill.branchId, now)),
        "refund",
      );

      const refundIds: string[] = [];
      let runningRefundedPaise = bill.refundedPaise;
      for (const { payment, amountPaise } of parts) {
        let notes = input.notes?.trim() || null;
        // An online payment is refunded through the gateway too, or the guest would never get the
        // money back (Tech_8.4.3). The key is the same for the same refund, so a retry is safe.
        if (payment.method === "online" && payment.reference) {
          const { providerRefundId } = await getOnlinePaymentProvider().refund({
            providerPaymentId: payment.reference,
            amountPaise,
            idempotencyKey: `refund:${payment.id}:${refundedOn.get(payment.id) ?? 0}:${amountPaise}`,
          });
          notes = [notes, `Gateway refund ${providerRefundId}`].filter(Boolean).join(" | ");
        }

        const [refund] = await tx
          .insert(refunds)
          .values({
            organizationId: bill.organizationId,
            branchId: bill.branchId,
            billId: bill.id,
            paymentId: payment.id,
            amountPaise,
            reason: input.reason.trim(),
            notes,
            issuedById: ctx.userId,
            businessDate,
            isTest: bill.isTest,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        refundIds.push(refund!.id);
        refundedOn.set(payment.id, (refundedOn.get(payment.id) ?? 0) + amountPaise);
        runningRefundedPaise += amountPaise;

        await audit(tx, {
          organizationId: bill.organizationId,
          branchId: bill.branchId,
          actor: { type: "staff", id: ctx.userId },
          action: "bill.refund_issued",
          entity: { type: "refund", id: refund!.id },
          after: {
            billId: bill.id,
            paymentId: payment.id,
            amountPaise,
            reason: input.reason,
            newRefundedPaise: runningRefundedPaise,
          },
        });
      }

      const newRefundedPaise = bill.refundedPaise + input.amountPaise;
      // A paid bill stays paid and owes nothing after a refund. Only a bill that is not yet paid in full can still owe money.
      const newDuePaise =
        bill.status === "paid" ? 0 : Math.max(0, bill.totalPaise - bill.paidPaise + newRefundedPaise);

      await tx
        .update(bills)
        .set({
          refundedPaise: newRefundedPaise,
          duePaise: newDuePaise,
          updatedAt: now,
        })
        .where(eq(bills.id, bill.id));

      // The guest's loyalty points and spend follow the refund (issue #53). The CRM listens for this event.
      await emitEvent(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        type: "bill.refunded",
        aggregateType: "bill",
        aggregateId: bill.id,
        payload: {
          billId: bill.id,
          refundIds,
          amountPaise: input.amountPaise,
          refundedTotalPaise: newRefundedPaise,
        },
      });

      return {
        refundId: refundIds[0]!,
        refundIds,
        billId: bill.id,
        amountPaise: input.amountPaise,
        refundedTotalPaise: newRefundedPaise,
      };
    });
  },
);
