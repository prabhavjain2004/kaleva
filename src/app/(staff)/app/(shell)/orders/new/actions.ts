"use server";

import { revalidatePath } from "next/cache";
import { AppError } from "@/lib/errors";
import { formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { placeStaffOrder, type StaffOrderResult } from "@/modules/orders";

/**
 * Places an order for a guest from the staff screen. The outlet and every permission check come from the session inside the
 * service; the form only carries the order itself and the request key that makes a retry return the same order.
 */
export const placeStaffOrderAction = staffFormAction<StaffOrderResult>(
  "orders.placeStaffOrderAction",
  async (ctx, fd) => {
    let raw: unknown;
    try {
      raw = JSON.parse(formText(fd, "data"));
    } catch {
      throw AppError.validation("The order could not be read. Reload the page and try again.");
    }
    const result = await placeStaffOrder(ctx, formText(fd, "idempotencyKey"), raw);
    revalidatePath("/app/orders");
    revalidatePath("/app/kitchen");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/tables");
    revalidatePath("/app/billing");
    revalidatePath("/app/pos");
    return { status: "ok", data: result };
  },
);
