"use server";

import { revalidatePath } from "next/cache";
import { AppError } from "@/lib/errors";
import { formNumberOr, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import type { CollectPayment } from "@/modules/billing";
import { markCounterOrderCollected, markCounterOrderReady } from "@/modules/orders";

const COLLECT_METHODS = ["cash", "upi_manual", "card_manual", "other"] as const;

/** The first tap on the counter board: the food is ready to hand over. The order and the permission come from the service. */
export const markCounterReadyAction = staffFormAction("counter.markReadyAction", async (ctx, fd) => {
  await markCounterOrderReady(ctx, formText(fd, "orderId"));
  revalidatePath("/app/counter");
  revalidatePath("/app/kitchen");
  revalidatePath("/app/pos");
  return { status: "ok", message: "Marked ready." };
});

/**
 * The second tap: the guest has their order and has paid. It closes the order and gives the invoice number. The form may say how
 * they paid (and, for cash, what was handed over); without it the payment is recorded as "other".
 */
export const markCounterCollectedAction = staffFormAction("counter.markCollectedAction", async (ctx, fd) => {
  const method = formText(fd, "method") || "other";
  if (!(COLLECT_METHODS as readonly string[]).includes(method)) {
    throw AppError.validation("Choose how the guest paid.");
  }
  const tenderedPaise = formNumberOr(fd, "tenderedPaise", 0);
  const how: CollectPayment = {
    method: method as CollectPayment["method"],
    ...(method === "cash" && tenderedPaise > 0 ? { tenderedPaise } : {}),
  };
  await markCounterOrderCollected(ctx, formText(fd, "orderId"), how);
  revalidatePath("/app/counter");
  revalidatePath("/app/kitchen");
  revalidatePath("/app/dashboard");
  revalidatePath("/app/tables");
  revalidatePath("/app/billing");
  revalidatePath("/app/pos");
  return { status: "ok", message: "Collected." };
});
