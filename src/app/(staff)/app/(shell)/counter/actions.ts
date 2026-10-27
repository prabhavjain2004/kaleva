"use server";

import { revalidatePath } from "next/cache";
import { formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { markCounterOrderCollected, markCounterOrderReady } from "@/modules/orders";

/** The first tap on the counter board: the food is ready to hand over. The order and the permission come from the service. */
export const markCounterReadyAction = staffFormAction("counter.markReadyAction", async (ctx, fd) => {
  await markCounterOrderReady(ctx, formText(fd, "orderId"));
  revalidatePath("/app/counter");
  revalidatePath("/app/kitchen");
  return { status: "ok", message: "Marked ready." };
});

/** The second tap: the guest has their order and has paid. It closes the order and gives the invoice number. */
export const markCounterCollectedAction = staffFormAction("counter.markCollectedAction", async (ctx, fd) => {
  await markCounterOrderCollected(ctx, formText(fd, "orderId"));
  revalidatePath("/app/counter");
  revalidatePath("/app/kitchen");
  revalidatePath("/app/dashboard");
  revalidatePath("/app/tables");
  revalidatePath("/app/billing");
  return { status: "ok", message: "Collected." };
});
