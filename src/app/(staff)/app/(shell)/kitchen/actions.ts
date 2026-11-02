"use server";

import { revalidatePath } from "next/cache";
import { formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  flagCannotMake,
  flagTicketDelay,
  markOrderServed,
  reassignTicket,
  recallTicket,
  resolveTicketFlag,
  transitionTicket,
  type TicketStatus,
} from "@/modules/orders";

export const transitionTicketAction = staffFormAction(
  "kitchen.transitionTicketAction",
  async (ctx, fd) => {
    const ticketId = formText(fd, "ticketId");
    const status = formText(fd, "status") as TicketStatus;
    const reason = formText(fd, "reason") || undefined;

    const result = await transitionTicket(ctx, ticketId, status, reason);
    revalidatePath("/app/kitchen");
    revalidatePath("/app/orders");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/tables");

    return {
      status: "ok",
      message: `Ticket moved to ${status}.`,
      result,
    };
  },
);

export const reassignTicketAction = staffFormAction(
  "kitchen.reassignTicketAction",
  async (ctx, fd) => {
    const ticketId = formText(fd, "ticketId");
    const targetStationId = formText(fd, "targetStationId");

    await reassignTicket(ctx, ticketId, targetStationId);
    revalidatePath("/app/kitchen");

    return {
      status: "ok",
      message: "Ticket reassigned to station.",
    };
  },
);

export const serveOrderAction = staffFormAction(
  "kitchen.serveOrderAction",
  async (ctx, fd) => {
    const orderId = formText(fd, "orderId");

    await markOrderServed(ctx, orderId);
    revalidatePath("/app/kitchen");
    revalidatePath("/app/orders");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/tables");

    return {
      status: "ok",
      message: "Order marked as served to guests.",
    };
  },
);

/** The kitchen takes a ready ticket back, with a reason (issue #79). */
export const recallTicketAction = staffFormAction(
  "kitchen.recallTicketAction",
  async (ctx, fd) => {
    await recallTicket(ctx, formText(fd, "ticketId"), formText(fd, "reason"));
    revalidatePath("/app/kitchen");
    revalidatePath("/app/orders");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/tables");
    return { status: "ok", message: "The ticket is back in the kitchen." };
  },
  { sensitive: true },
);

/** The kitchen says a ticket is running late (issue #79). */
export const flagTicketDelayAction = staffFormAction("kitchen.flagTicketDelayAction", async (ctx, fd) => {
  const minutes = formText(fd, "newEstimateMinutes");
  await flagTicketDelay(ctx, formText(fd, "ticketId"), {
    reason: formText(fd, "reason"),
    newEstimateMinutes: minutes ? Number(minutes) : null,
  });
  revalidatePath("/app/kitchen");
  revalidatePath("/app/orders");
  return { status: "ok", message: "Marked as running late." };
});

/** The kitchen says a dish cannot be made (issue #79). Nothing on the order changes by itself. */
export const flagCannotMakeAction = staffFormAction("kitchen.flagCannotMakeAction", async (ctx, fd) => {
  const result = await flagCannotMake(ctx, formText(fd, "ticketId"), {
    ticketItemId: formText(fd, "ticketItemId"),
    reason: formText(fd, "reason"),
    markSoldOut: formText(fd, "markSoldOut") === "yes",
  });
  revalidatePath("/app/kitchen");
  revalidatePath("/app/orders");
  revalidatePath("/app/menu");
  return {
    status: "ok",
    message: result.soldOut
      ? "Marked as cannot make and sold out here. The team has been told."
      : "Marked as cannot make. The team has been told.",
  };
});

/** Someone decided what to do about a flag, or a delay is no longer needed (issue #79). */
export const resolveTicketFlagAction = staffFormAction("kitchen.resolveTicketFlagAction", async (ctx, fd) => {
  await resolveTicketFlag(ctx, formText(fd, "flagId"));
  revalidatePath("/app/kitchen");
  revalidatePath("/app/orders");
  return { status: "ok", message: "Done." };
});
