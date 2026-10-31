import { and, desc, eq, isNull, or } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, decide, forTenant, loadTenantContext, type TenantContext } from "@/modules/access";
import { verifyStaffPassword } from "@/modules/identity";
import { assertBranchVisible } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { recalculateBillTx } from "./service";
import { bills, billLines, billAdjustments } from "./schema";

/** A manager who approves a discount above the cashier's limit by typing their own email and password. */
export type DiscountApprover = { email: string; password: string };

export type ApplyDiscountInput = {
  type: "percent" | "amount";
  percentBp?: number;
  amountPaise?: number;
  reason: string;
  approver?: DiscountApprover;
};

/** Coupon discounts are written with this start to their reason, so a manual discount can tell a coupon is already on the bill. */
export const COUPON_REASON_PREFIX = "Coupon ";

const APPROVAL_REFUSED = "The approver's email or password is not right, or they cannot approve this discount.";

/**
 * Works out who is approving. The password is checked here, on the server, and the person must belong to this organisation.
 * Every failure gives the same message, so it cannot be used to find out who works here.
 */
async function resolveApprover(ctx: TenantContext, approver: DiscountApprover): Promise<TenantContext> {
  const approverId = await verifyStaffPassword(approver.email ?? "", approver.password ?? "");
  const approverCtx = approverId ? await loadTenantContext({ userId: approverId, orgId: ctx.orgId }) : null;
  if (!approverCtx) throw AppError.rule(APPROVAL_REFUSED);
  if (approverCtx.userId === ctx.userId) {
    throw AppError.rule("You cannot approve your own discount. Ask a manager to sign in here.");
  }
  return approverCtx;
}

/**
 * Applies a discount to an open bill with permission and limits check (Tech_6.3.1, Tech_6.3.2).
 * If discount exceeds the staff member's limit, an approver ID with sufficient limit is required.
 */
export const applyDiscount = defineService(
  "billing.applyDiscount",
  async (ctx: TenantContext, billId: string, input: ApplyDiscountInput) => {
    if (!can(ctx, "discounts.apply")) {
      throw AppError.forbidden("You do not have permission to give discounts.");
    }

    if (!input.reason?.trim()) {
      throw AppError.validation("Provide a reason for the discount.", {
        reason: ["Reason is required."],
      });
    }

    // The manager's sign-in is checked before the bill is locked, so a slow password check does not hold the lock.
    const approverCtx = input.approver ? await resolveApprover(ctx, input.approver) : null;

    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(eq(bills.id, billId))
        .for("update");

      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);

      if (bill.status === "paid" || bill.status === "void") {
        throw AppError.rule("Cannot add a discount to a settled or voided bill.");
      }

      if (bill.frozenAt) {
        throw AppError.rule("The bill is frozen because a payment was already recorded.");
      }

      // The server decides what a discount may be, whatever the form sent (issue #46).
      if (input.type === "percent") {
        const bp = input.percentBp;
        if (!Number.isInteger(bp) || (bp as number) < 1 || (bp as number) > 10000) {
          throw AppError.validation("Enter a discount between 0.01% and 100%.", {
            percentBp: ["Enter a discount between 0.01% and 100%."],
          });
        }
      } else {
        const amount = input.amountPaise;
        if (!Number.isInteger(amount) || (amount as number) < 1 || (amount as number) > bill.subtotalPaise) {
          throw AppError.validation("Enter an amount above zero and no more than the bill's subtotal.", {
            amountPaise: ["Enter an amount above zero and no more than the bill's subtotal."],
          });
        }
      }

      // A bill carries one discount (issue #52). A manual discount can be entered again to correct it, but a coupon is never
      // overwritten, because its use has already been counted.
      const [currentDiscount] = await tx
        .select()
        .from(billAdjustments)
        .where(
          and(
            eq(billAdjustments.billId, billId),
            isNull(billAdjustments.billLineId),
            or(eq(billAdjustments.type, "percent_discount"), eq(billAdjustments.type, "amount_discount")),
          ),
        )
        .orderBy(desc(billAdjustments.createdAt))
        .limit(1);
      if (currentDiscount?.reason.startsWith(COUPON_REASON_PREFIX)) {
        throw AppError.rule("This bill already has a coupon. A bill takes one discount.");
      }

      // Check user discount limit
      const decision = decide(ctx, "discounts.apply");
      const userMaxPercent = ctx.kind === "admin" ? 100 : (decision.limits["discounts.apply"]?.maxPercent ?? 0);

      let requestedPercent = 0;
      if (input.type === "percent") {
        requestedPercent = (input.percentBp ?? 0) / 100;
      } else if (bill.subtotalPaise > 0) {
        // Amount discount: convert to effective percent of subtotal
        requestedPercent = ((input.amountPaise ?? 0) / bill.subtotalPaise) * 100;
      }

      let approvedById: string | null = null;
      if (requestedPercent > userMaxPercent) {
        if (!approverCtx) {
          throw AppError.rule(
            `This discount (${requestedPercent.toFixed(1)}%) exceeds your limit (${userMaxPercent}%). Manager approval is required.`,
            { needsApproval: true, limit: userMaxPercent },
          );
        }
        // The approver's own limit has to cover it, in this outlet.
        const approverDecision = decide(approverCtx, "discounts.apply", { branchId: bill.branchId });
        const approverMax = approverCtx.kind === "admin" ? 100 : (approverDecision.limits["discounts.apply"]?.maxPercent ?? 0);
        if (!approverDecision.allowed || requestedPercent > approverMax) throw AppError.rule(APPROVAL_REFUSED);
        approvedById = approverCtx.userId;
      }

      // bill_adjustments is append-only (no delete). The latest discount adjustment is used.

      // Insert adjustment
      const now = new Date();
      await tx.insert(billAdjustments).values({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        billLineId: null,
        type: input.type === "percent" ? "percent_discount" : "amount_discount",
        percentBp: input.percentBp ?? null,
        amountPaise: input.amountPaise ?? 0,
        reason: input.reason.trim(),
        appliedById: ctx.userId ?? bill.organizationId,
        approvedById: approvedById,
        isTest: bill.isTest,
        createdAt: now,
        updatedAt: now,
      });

      // Recalculate bill
      await recalculateBillTx(tx, billId);

      await audit(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.discount_applied",
        entity: { type: "bill", id: bill.id },
        after: {
          type: input.type,
          percentBp: input.percentBp,
          amountPaise: input.amountPaise,
          reason: input.reason,
          approvedById,
        },
      });

      return { success: true };
    });
  },
);

/**
 * Marks an individual item line as complimentary (Tech_6.3.1, UX_6.3.2).
 */
export const compBillLine = defineService(
  "billing.compBillLine",
  async (ctx: TenantContext, billId: string, lineId: string, reason: string) => {
    if (!can(ctx, "comps.issue")) {
      throw AppError.forbidden("You do not have permission to give complimentary items.");
    }

    if (!reason?.trim()) {
      throw AppError.validation("Provide a reason for comping this dish.", {
        reason: ["Reason is required."],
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

      if (bill.status === "paid" || bill.status === "void") {
        throw AppError.rule("Cannot comp items on a settled or voided bill.");
      }

      if (bill.frozenAt) {
        throw AppError.rule("The bill is frozen because a payment was already recorded.");
      }

      const [line] = await tx
        .select()
        .from(billLines)
        .where(and(or(eq(billLines.id, lineId), eq(billLines.orderLineId, lineId)), eq(billLines.billId, billId)))
        .limit(1);

      if (!line) throw AppError.notFound("Bill line not found.");

      const now = new Date();
      await tx.insert(billAdjustments).values({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        billLineId: line.orderLineId,
        type: "comp",
        amountPaise: line.grossPaise,
        reason: reason.trim(),
        appliedById: ctx.userId ?? bill.organizationId,
        isTest: bill.isTest,
        createdAt: now,
        updatedAt: now,
      });

      await tx
        .update(billLines)
        .set({
          status: "comped",
          adjustmentReason: reason.trim(),
          compedBy: ctx.userId ?? null,
          updatedAt: now,
        })
        .where(eq(billLines.id, line.id));

      await recalculateBillTx(tx, billId);

      await audit(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.line_comped",
        entity: { type: "bill_line", id: line.id },
        after: { lineId: line.id, itemName: line.itemName, reason },
      });

      return { success: true };
    });
  },
);

/**
 * Voids an item line before settlement (Tech_6.3.1, UX_6.3.2).
 */
export const voidBillLine = defineService(
  "billing.voidBillLine",
  async (ctx: TenantContext, billId: string, lineId: string, reason: string) => {
    if (!can(ctx, "voids.issue")) {
      throw AppError.forbidden("You do not have permission to void items.");
    }

    if (!reason?.trim()) {
      throw AppError.validation("Provide a reason for voiding this dish.", {
        reason: ["Reason is required."],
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

      if (bill.status === "paid" || bill.status === "void") {
        throw AppError.rule("Cannot void items on a settled or voided bill.");
      }

      if (bill.frozenAt) {
        throw AppError.rule("The bill is frozen because a payment was already recorded.");
      }

      const [line] = await tx
        .select()
        .from(billLines)
        .where(and(or(eq(billLines.id, lineId), eq(billLines.orderLineId, lineId)), eq(billLines.billId, billId)))
        .limit(1);

      if (!line) throw AppError.notFound("Bill line not found.");

      const now = new Date();
      await tx.insert(billAdjustments).values({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        billLineId: line.orderLineId,
        type: "void",
        amountPaise: line.grossPaise,
        reason: reason.trim(),
        appliedById: ctx.userId ?? bill.organizationId,
        isTest: bill.isTest,
        createdAt: now,
        updatedAt: now,
      });

      await tx
        .update(billLines)
        .set({
          status: "voided",
          adjustmentReason: reason.trim(),
          voidedBy: ctx.userId ?? null,
          updatedAt: now,
        })
        .where(eq(billLines.id, line.id));

      await recalculateBillTx(tx, billId);

      await audit(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.line_voided",
        entity: { type: "bill_line", id: line.id },
        after: { lineId: line.id, itemName: line.itemName, reason },
      });

      return { success: true };
    });
  },
);

/**
 * Voids an entire bill (Tech_6.3.1).
 */
export const voidBill = defineService(
  "billing.voidBill",
  async (ctx: TenantContext, billId: string, reason: string) => {
    if (!can(ctx, "voids.issue")) {
      throw AppError.forbidden("You do not have permission to void bills.");
    }

    if (!reason?.trim()) {
      throw AppError.validation("Provide a reason for voiding this bill.", {
        reason: ["Reason is required."],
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
        return { success: true };
      }

      if (bill.paidPaise > 0) {
        throw AppError.rule("Cannot void a bill with recorded payments. Issue refunds first.");
      }

      const now = new Date();
      await tx
        .update(bills)
        .set({
          status: "void",
          voidedAt: now,
          voidedReason: reason.trim(),
          voidedBy: ctx.userId ?? null,
          updatedAt: now,
        })
        .where(eq(bills.id, billId));

      await audit(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.voided",
        entity: { type: "bill", id: bill.id },
        after: { reason },
      });

      return { success: true };
    });
  },
);
