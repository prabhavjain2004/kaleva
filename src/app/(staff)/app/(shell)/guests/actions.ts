"use server";

import { revalidatePath } from "next/cache";
import { formBool, formNumber, formNumberOr, formRupees, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  adjustLoyaltyPoints,
  applyCouponToBill,
  createCoupon,
  createCustomer,
  linkBillToCustomer,
  redeemLoyaltyPoints,
  revealCustomerPhone,
  saveLoyaltyRules,
  setCouponActive,
  setCustomerConsent,
  updateCustomer,
  type ConsentPurpose,
} from "@/modules/crm";

const PATH = "/app/guests";

export const createCustomerAction = staffFormAction("crm.createCustomerAction", async (ctx, fd) => {
  const created = await createCustomer(ctx, {
    name: formText(fd, "name"),
    phone: formText(fd, "phone"),
    notes: formText(fd, "notes"),
    consents: {
      marketing_sms: formBool(fd, "marketing_sms"),
      receipt_whatsapp: formBool(fd, "receipt_whatsapp"),
      loyalty: formBool(fd, "loyalty"),
    },
  });
  revalidatePath(PATH);
  void created;
  return { status: "ok", message: "Guest added." };
});

export const updateCustomerAction = staffFormAction("crm.updateCustomerAction", async (ctx, fd) => {
  await updateCustomer(ctx, formText(fd, "customerId"), { name: formText(fd, "name"), notes: formText(fd, "notes") });
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});

export const setConsentAction = staffFormAction("crm.setConsentAction", async (ctx, fd) => {
  await setCustomerConsent(ctx, formText(fd, "customerId"), formText(fd, "purpose") as ConsentPurpose, formText(fd, "granted") === "yes");
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});

/** Returns the full number to the screen that asked. Every call is audited by the service. */
export const revealPhoneAction = staffFormAction<{ phone: string }>("crm.revealPhoneAction", async (ctx, fd) => {
  const phone = await revealCustomerPhone(ctx, formText(fd, "customerId"));
  return { status: "ok", data: { phone } };
});

export const adjustPointsAction = staffFormAction("crm.adjustPointsAction", async (ctx, fd) => {
  const result = await adjustLoyaltyPoints(ctx, formText(fd, "customerId"), formNumber(fd, "points", "the points"), formText(fd, "reason"));
  revalidatePath(PATH);
  return { status: "ok", message: `Done. The guest now has ${result.balance} points.` };
});

export const linkBillAction = staffFormAction("crm.linkBillAction", async (ctx, fd) => {
  const result = await linkBillToCustomer(ctx, formText(fd, "customerId"), formText(fd, "billId"));
  revalidatePath(PATH);
  return { status: "ok", message: result.pointsAwarded > 0 ? `Attached. ${result.pointsAwarded} points added.` : "Attached." };
});

export const redeemPointsAction = staffFormAction("crm.redeemPointsAction", async (ctx, fd) => {
  const result = await redeemLoyaltyPoints(ctx, formText(fd, "customerId"), formText(fd, "billId"), formNumber(fd, "points", "the points"));
  revalidatePath("/app/billing");
  revalidatePath("/app/pos");
  return { status: "ok", message: `Discount of ₹${(result.discountPaise / 100).toFixed(2)} added to the bill.` };
});

export const saveLoyaltyRulesAction = staffFormAction("crm.saveLoyaltyRulesAction", async (ctx, fd) => {
  await saveLoyaltyRules(ctx, {
    enabled: formBool(fd, "enabled"),
    pointsPerBlock: formNumberOr(fd, "pointsPerBlock", 1),
    blockPaise: formRupees(fd, "block", "the spend that earns points") ?? 10000,
    pointValuePaise: formRupees(fd, "pointValue", "what one point is worth") ?? 100,
    minRedeemPoints: formNumberOr(fd, "minRedeemPoints", 10),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Loyalty rules saved." };
});

export const createCouponAction = staffFormAction("crm.createCouponAction", async (ctx, fd) => {
  const type = formText(fd, "type") === "amount" ? "amount" : "percent";
  await createCoupon(ctx, {
    code: formText(fd, "code"),
    description: formText(fd, "description"),
    type,
    value: type === "percent" ? Math.round(formNumber(fd, "value", "the percent") * 100) : (formRupees(fd, "value", "the amount") ?? 0),
    minBillPaise: formRupees(fd, "minBill", "the smallest bill", { optional: true }) ?? 0,
    validFrom: formText(fd, "validFrom") || undefined,
    validTo: formText(fd, "validTo") || undefined,
    maxUses: formText(fd, "maxUses") ? formNumber(fd, "maxUses", "the number of uses") : undefined,
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Coupon created." };
});

export const setCouponActiveAction = staffFormAction("crm.setCouponActiveAction", async (ctx, fd) => {
  await setCouponActive(ctx, formText(fd, "couponId"), formText(fd, "active") === "yes");
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});

export const applyCouponAction = staffFormAction("crm.applyCouponAction", async (ctx, fd) => {
  const result = await applyCouponToBill(ctx, formText(fd, "billId"), formText(fd, "code"));
  revalidatePath("/app/billing");
  revalidatePath("/app/pos");
  return { status: "ok", message: `Coupon applied. Discount ₹${(result.discountPaise / 100).toFixed(2)}.` };
});
