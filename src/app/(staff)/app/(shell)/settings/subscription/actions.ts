"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formBool, formStrings, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  cancelAutopay,
  createCheckout,
  quoteCheckout,
  setAddonRenewal,
  simulateProviderOutcome,
  startAutopay,
  type QuoteView,
} from "@/modules/subscriptions";

/**
 * Billing actions for the owner (Tech_8.3). Prices are never taken from the browser: the form only says which outlets, which
 * products, how many days and which promo code, and the server prices it from the catalogue.
 */

const BILLING_PATH = "/app/plan";

/** Reads the checkout form: each ticked outlet gets the core subscription, and each ticked add-on box adds that add-on. */
function readCheckout(fd: FormData) {
  const days = Number(formText(fd, "durationDays"));
  const outlets = formStrings(fd, "outlet");
  const addons = formStrings(fd, "addon");
  const lines = [
    ...outlets.map((branchId) => ({ branchId, productSlug: formText(fd, "coreSlug"), durationDays: days })),
    ...addons.map((v) => {
      const [branchId = "", productSlug = ""] = v.split("|");
      return { branchId, productSlug, durationDays: days };
    }),
  ];
  const promo = formText(fd, "promoCode").trim();
  return { lines, ...(promo ? { promoCode: promo } : {}) };
}

/** Shows what the chosen outlets and products would cost, before anything is paid. */
export const quoteCheckoutAction = staffFormAction<QuoteView>("settings.quoteCheckout", async (ctx, fd) => {
  const quote = await quoteCheckout(ctx, readCheckout(fd));
  return { status: "ok", data: quote };
});

/** Creates the payment and sends the owner to pay. Nothing is activated until the provider confirms. */
export const startCheckoutAction = staffFormAction("settings.startCheckout", async (ctx, fd) => {
  const result = await createCheckout(ctx, readCheckout(fd), formText(fd, "idempotencyKey"));
  revalidatePath(BILLING_PATH);
  if (result.checkoutUrl) redirect(result.checkoutUrl);
  if (result.status === "succeeded") return { status: "ok", message: "Done. Your plan is active." };
  return { status: "ok", message: "Your payment has already been started. It shows below once it is confirmed." };
});

/** Sets up autopay and sends the owner to approve it in the payment window. Nothing is charged until the provider confirms. */
export const startAutopayAction = staffFormAction("settings.startAutopay", async (ctx, fd) => {
  const result = await startAutopay(ctx, readCheckout(fd), formText(fd, "idempotencyKey"));
  revalidatePath(BILLING_PATH);
  redirect(result.checkoutUrl);
});

/** Switches autopay off at once. What is already paid for stays. */
export const cancelAutopayAction = staffFormAction("settings.cancelAutopay", async (ctx) => {
  await cancelAutopay(ctx);
  revalidatePath(BILLING_PATH);
  return {
    status: "ok",
    message: "Autopay is off. You will not be charged again, and your plan stays active until the days you paid for end.",
  };
});

export const setAddonRenewalAction = staffFormAction("settings.setAddonRenewal", async (ctx, fd) => {
  await setAddonRenewal(ctx, {
    branchId: formText(fd, "branchId"),
    productSlug: formText(fd, "productSlug"),
    renew: formBool(fd, "renew"),
  });
  revalidatePath(BILLING_PATH);
  return { status: "ok", message: formBool(fd, "renew") ? "It will renew again." : "It will not renew. It keeps working until the time you paid for ends." };
});

/** Development and preview only: plays the part of the payment provider. Refused in production. */
export const simulateProviderAction = staffFormAction("settings.simulateProvider", async (ctx, fd) => {
  const outcome = formText(fd, "outcome") === "failure" ? "failure" : "success";
  await simulateProviderOutcome(ctx, { kind: "payment", id: formText(fd, "id"), outcome });
  revalidatePath(BILLING_PATH);
  redirect(BILLING_PATH);
});
