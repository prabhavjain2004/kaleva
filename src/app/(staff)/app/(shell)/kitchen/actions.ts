"use server";

import { revalidatePath } from "next/cache";
import { formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  markOrderServed,
  reassignTicket,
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
