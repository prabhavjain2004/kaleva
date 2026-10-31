"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formJson, formNumber, formNumberOr, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { releaseCouponForVoidedBill } from "@/modules/crm";
import {
  applyDiscount,
  compBillLine,
  createPayLink,
  createBillSplits,
  getOrCreateBillForSession,
  issueRefund,
  recordDailyReconciliation,
  recordPayment,
  voidBill,
  voidBillLine,
  type PaymentMethod,
} from "@/modules/billing";

const splitInputSchema = z.array(
  z.object({
    splitType: z.enum(["by_amount", "by_item", "by_person"]),
    label: z.string().trim().min(1),
    amountPaise: z.number().int().min(1),
  }),
);

/** The only way a bill is opened from the cashier screen: viewing a table writes nothing (issue #12). */
export const openBillAction = staffFormAction(
  "billing.openBillAction",
  async (ctx, fd) => {
    await getOrCreateBillForSession(ctx, formText(fd, "sessionId"));
    revalidatePath("/app/billing");
    revalidatePath("/app/tables");
    return { status: "ok", message: "Bill opened." };
  },
);

export const createPayLinkAction = staffFormAction(
  "billing.createPayLinkAction",
  async (ctx, fd) => {
    const link = await createPayLink(ctx, formText(fd, "billId"));
    revalidatePath("/app/billing");
    return { status: "ok", message: "Payment link ready.", data: { url: link.url } };
  },
);

export const applyDiscountAction = staffFormAction(
  "billing.applyDiscountAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const type = formText(fd, "type") === "percent" ? "percent" : "amount";
    const percentBp = formNumberOr(fd, "percentBp", 0);
    const amountPaise = formNumberOr(fd, "amountPaise", 0);
    const reason = formText(fd, "reason");
    const approverEmail = formText(fd, "approverEmail");
    const approverPassword = formText(fd, "approverPassword");

    await applyDiscount(ctx, billId, {
      type,
      percentBp: type === "percent" ? percentBp : undefined,
      amountPaise: type === "amount" ? amountPaise : undefined,
      reason,
      approver: approverEmail && approverPassword ? { email: approverEmail, password: approverPassword } : undefined,
    });

    revalidatePath("/app/billing");
    revalidatePath("/app/tables");
    return { status: "ok", message: "Discount applied to bill." };
  },
);

export const compBillLineAction = staffFormAction(
  "billing.compBillLineAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const lineId = formText(fd, "lineId");
    const reason = formText(fd, "reason");

    await compBillLine(ctx, billId, lineId, reason);

    revalidatePath("/app/billing");
    revalidatePath("/app/tables");
    return { status: "ok", message: "Dish marked as complimentary." };
  },
);

export const voidBillLineAction = staffFormAction(
  "billing.voidBillLineAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const lineId = formText(fd, "lineId");
    const reason = formText(fd, "reason");

    await voidBillLine(ctx, billId, lineId, reason);

    revalidatePath("/app/billing");
    revalidatePath("/app/tables");
    return { status: "ok", message: "Dish voided from bill." };
  },
);

export const voidBillAction = staffFormAction(
  "billing.voidBillAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const reason = formText(fd, "reason");

    await voidBill(ctx, billId, reason);
    // A coupon used on this bill goes back to the coupon, so the guest's next visit can use it (issue #52).
    await releaseCouponForVoidedBill(ctx, billId);

    revalidatePath("/app/billing");
    revalidatePath("/app/tables");
    return { status: "ok", message: "Bill voided." };
  },
);

export const recordPaymentAction = staffFormAction(
  "billing.recordPaymentAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const method = formText(fd, "method") as PaymentMethod;
    const amountPaise = formNumber(fd, "amountPaise", "payment amount");
    const tenderedPaise = formNumberOr(fd, "tenderedPaise", 0) || undefined;
    const reference = formText(fd, "reference") || undefined;
    const idempotencyKey = formText(fd, "idempotencyKey");

    const result = await recordPayment(ctx, billId, {
      method,
      amountPaise,
      tenderedPaise,
      reference,
      idempotencyKey,
    });

    revalidatePath("/app/billing");
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");

    const changeMsg =
      result.changePaise > 0
        ? ` Change to return: ₹${(result.changePaise / 100).toFixed(2)}.`
        : "";
    const closedMsg = result.sessionClosed ? " Table is now free." : "";

    return {
      status: "ok",
      message: `Payment of ₹${(amountPaise / 100).toFixed(2)} recorded.${changeMsg}${closedMsg}`,
      data: result,
    };
  },
);

export const splitBillAction = staffFormAction(
  "billing.splitBillAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const splits = formJson(fd, "splits", splitInputSchema);

    await createBillSplits(ctx, billId, splits);

    revalidatePath("/app/billing");
    return { status: "ok", message: "Bill splits created." };
  },
);

export const issueRefundAction = staffFormAction(
  "billing.issueRefundAction",
  async (ctx, fd) => {
    const billId = formText(fd, "billId");
    const paymentId = formText(fd, "paymentId") || undefined;
    const amountPaise = formNumber(fd, "amountPaise", "refund amount");
    const reason = formText(fd, "reason");
    const notes = formText(fd, "notes") || undefined;

    const result = await issueRefund(ctx, billId, {
      paymentId,
      amountPaise,
      reason,
      notes,
    });

    revalidatePath("/app/billing");
    return {
      status: "ok",
      message: `Refund of ₹${(amountPaise / 100).toFixed(2)} issued.`,
      data: result,
    };
  },
);

export const recordReconciliationAction = staffFormAction(
  "billing.recordReconciliationAction",
  async (ctx, fd) => {
    const branchId = formText(fd, "branchId");
    const businessDate = formText(fd, "businessDate");
    const countedCashPaise = formNumber(fd, "countedCashPaise", "counted cash");
    const notes = formText(fd, "notes") || undefined;

    const result = await recordDailyReconciliation(
      ctx,
      branchId,
      businessDate,
      countedCashPaise,
      notes,
    );

    revalidatePath("/app/billing");
    return {
      status: "ok",
      message: "Daily reconciliation recorded.",
      data: result,
    };
  },
);
