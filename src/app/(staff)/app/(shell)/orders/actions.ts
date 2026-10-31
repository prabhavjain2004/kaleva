"use server";

import { revalidatePath } from "next/cache";
import { formJson, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  cancelOrder,
  confirmAllOrders,
  confirmOrder,
  declineOrder,
  editAndConfirmOrder,
  editOrderInputSchema,
  markOrderServed,
} from "@/modules/orders";

export const confirmOrderAction = staffFormAction(
  "orders.confirmOrderAction",
  async (ctx, fd) => {
    const orderId = formText(fd, "orderId");
    await confirmOrder(ctx, orderId);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    return { status: "ok", message: "Order confirmed and sent to preparation counters." };
  },
);

export const confirmAllOrdersAction = staffFormAction(
  "orders.confirmAllOrdersAction",
  async (ctx, fd) => {
    const branchId = formText(fd, "branchId");
    const { confirmedCount } = await confirmAllOrders(ctx, branchId);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    return { status: "ok", message: `Confirmed ${confirmedCount} orders.` };
  },
);

export const declineOrderAction = staffFormAction(
  "orders.declineOrderAction",
  async (ctx, fd) => {
    const orderId = formText(fd, "orderId");
    const reason = formText(fd, "reason");
    const note = formText(fd, "note") || undefined;
    await declineOrder(ctx, orderId, reason, note);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    return { status: "ok", message: "Order declined." };
  },
);

export const editAndConfirmOrderAction = staffFormAction(
  "orders.editAndConfirmOrderAction",
  async (ctx, fd) => {
    const input = formJson(fd, "data", editOrderInputSchema);
    await editAndConfirmOrder(ctx, input);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    return { status: "ok", message: "Order revised, confirmed, and sent to counters." };
  },
);

export const cancelOrderAction = staffFormAction(
  "orders.cancelOrderAction",
  async (ctx, fd) => {
    const orderId = formText(fd, "orderId");
    const reason = formText(fd, "reason");
    const { isWaste } = await cancelOrder(ctx, orderId, reason);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/tables");
    return {
      status: "ok",
      message: isWaste
        ? "Order cancelled and marked as kitchen wastage."
        : "Order cancelled.",
    };
  },
  { sensitive: true },
);

export const markOrderServedAction = staffFormAction(
  "orders.markOrderServedAction",
  async (ctx, fd) => {
    const orderId = formText(fd, "orderId");
    await markOrderServed(ctx, orderId);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/tables");
    return { status: "ok", message: "Order marked as served." };
  },
);

