"use server";

import { revalidatePath } from "next/cache";
import { formRupees, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { createExpense, createExpenseCategory, decideExpense, markExpensePaid } from "@/modules/expenses";

const PATH = "/app/expenses";

export const createExpenseAction = staffFormAction("expenses.createExpenseAction", async (ctx, fd) => {
  const result = await createExpense(ctx, formText(fd, "branchId"), {
    categoryId: formText(fd, "categoryId"),
    amountPaise: formRupees(fd, "amount", "the amount") ?? 0,
    expenseDate: formText(fd, "expenseDate"),
    dueDate: formText(fd, "dueDate") || undefined,
    paymentStatus: formText(fd, "paymentStatus") === "pending" ? "pending" : "paid",
    note: formText(fd, "note"),
    receiptId: formText(fd, "receiptId") || undefined,
  });
  revalidatePath(PATH);
  return {
    status: "ok",
    message: result.approvalStatus === "pending" ? "Saved. It is above the limit, so it waits for approval." : "Expense saved.",
  };
});

export const createExpenseCategoryAction = staffFormAction("expenses.createExpenseCategoryAction", async (ctx, fd) => {
  await createExpenseCategory(ctx, { name: formText(fd, "name"), description: formText(fd, "description") });
  revalidatePath(PATH);
  return { status: "ok", message: "Category added." };
});

export const markExpensePaidAction = staffFormAction("expenses.markExpensePaidAction", async (ctx, fd) => {
  await markExpensePaid(ctx, formText(fd, "expenseId"));
  revalidatePath(PATH);
  return { status: "ok", message: "Marked paid." };
});

export const decideExpenseAction = staffFormAction("expenses.decideExpenseAction", async (ctx, fd) => {
  const approve = formText(fd, "decision") === "approve";
  await decideExpense(ctx, formText(fd, "expenseId"), { approve, note: formText(fd, "note") });
  revalidatePath(PATH);
  return { status: "ok", message: approve ? "Approved." : "Rejected." };
});
