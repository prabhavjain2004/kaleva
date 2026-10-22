"use server";

import { revalidatePath } from "next/cache";
import { formNumber, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { closeDay, reopenDay } from "@/modules/reports";

export const closeDayAction = staffFormAction(
  "reports.closeDayAction",
  async (ctx, fd) => {
    const branchId = formText(fd, "branchId");
    const businessDate = formText(fd, "businessDate");
    const countedCashPaise = formNumber(fd, "countedCashPaise", "Counted Cash");
    const notes = formText(fd, "notes") || undefined;

    const result = await closeDay(ctx, {
      branchId,
      businessDate,
      countedCashPaise,
      notes,
    });

    revalidatePath("/app/reports");
    return {
      status: "ok",
      message: `Business day ${businessDate} closed. Variance: ₹${(result.variancePaise / 100).toFixed(2)}.`,
    };
  },
);

export const reopenDayAction = staffFormAction(
  "reports.reopenDayAction",
  async (ctx, fd) => {
    const branchId = formText(fd, "branchId");
    const businessDate = formText(fd, "businessDate");
    const reason = formText(fd, "reason");

    await reopenDay(ctx, {
      branchId,
      businessDate,
      reason,
    });

    revalidatePath("/app/reports");
    return {
      status: "ok",
      message: `Business day ${businessDate} reopened successfully.`,
    };
  },
);
