import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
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

/**
 * Issues a refund against a settled or partially paid bill (Tech_6.7.1, Tech_6.7.2).
 * New rows are added; the original bill data remains untouched.
 */
export const issueRefund = defineService(
  "billing.issueRefund",
  async (ctx: TenantContext, billId: string, input: IssueRefundInput) => {
    if (!can(ctx, "refunds.issue")) {
      throw AppError.forbidden("You do not have permission to issue refunds.");
    }

    if (!input.reason?.trim()) {
      throw AppError.validation("Provide a reason for the refund.", {
        reason: ["Reason is required."],
      });
    }

    if (!input.amountPaise || input.amountPaise <= 0) {
      throw AppError.validation("Refund amount must be greater than zero.", {
        amount: ["Enter a valid refund amount."],
      });
    }

    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(eq(bills.id, billId))
        .for("update");

      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);

      if (bill.status === "void") {
        throw AppError.rule("Cannot refund a voided bill.");
      }

      const availableToRefund = bill.paidPaise - bill.refundedPaise;
      if (input.amountPaise > availableToRefund) {
        throw AppError.rule(
          `Refund amount (₹${(input.amountPaise / 100).toFixed(2)}) cannot exceed the net collected amount (₹${(availableToRefund / 100).toFixed(2)}).`,
        );
      }

      if (input.paymentId) {
        const [payment] = await tx
          .select()
          .from(payments)
          .where(eq(payments.id, input.paymentId))
          .limit(1);

        if (!payment || payment.billId !== bill.id) {
          throw AppError.notFound("Payment tender not found on this bill.");
        }
        if (input.amountPaise > payment.amountPaise) {
          throw AppError.rule("A refund cannot be more than the payment it is for.");
        }

        // An online payment is refunded through the gateway too, or the guest would never get the
        // money back (Tech_8.4.3). The key is the same for the same refund, so a retry is safe.
        if (payment.method === "online" && payment.reference) {
          const { providerRefundId } = await getOnlinePaymentProvider().refund({
            providerPaymentId: payment.reference,
            amountPaise: input.amountPaise,
            idempotencyKey: `refund:${payment.id}:${bill.refundedPaise}:${input.amountPaise}`,
          });
          input = { ...input, notes: [input.notes?.trim(), `Gateway refund ${providerRefundId}`].filter(Boolean).join(" | ") };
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

      const [refund] = await tx
        .insert(refunds)
        .values({
          organizationId: bill.organizationId,
          branchId: bill.branchId,
          billId: bill.id,
          paymentId: input.paymentId ?? null,
          amountPaise: input.amountPaise,
          reason: input.reason.trim(),
          notes: input.notes?.trim() || null,
          issuedById: ctx.userId ?? bill.organizationId,
          businessDate,
          isTest: bill.isTest,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const newRefundedPaise = bill.refundedPaise + input.amountPaise;
      const newDuePaise = Math.max(0, bill.totalPaise - bill.paidPaise + newRefundedPaise);

      await tx
        .update(bills)
        .set({
          refundedPaise: newRefundedPaise,
          duePaise: newDuePaise,
          updatedAt: now,
        })
        .where(eq(bills.id, bill.id));

      await audit(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.refund_issued",
        entity: { type: "refund", id: refund!.id },
        after: {
          billId: bill.id,
          paymentId: input.paymentId,
          amountPaise: input.amountPaise,
          reason: input.reason,
          newRefundedPaise,
        },
      });

      return {
        refundId: refund!.id,
        billId: bill.id,
        amountPaise: input.amountPaise,
        refundedTotalPaise: newRefundedPaise,
      };
    });
  },
);
