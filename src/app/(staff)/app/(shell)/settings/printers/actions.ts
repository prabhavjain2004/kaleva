"use server";

import { revalidatePath } from "next/cache";
import { formBool, formNumberOr, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { markPrintJob, printReceipt, printTestPage, savePrinter, type PrinterKind } from "@/modules/printing";

const PATH = "/app/settings/printers";

export const savePrinterAction = staffFormAction("printing.savePrinterAction", async (ctx, fd) => {
  await savePrinter(ctx, formText(fd, "branchId"), {
    id: formText(fd, "printerId") || undefined,
    name: formText(fd, "name"),
    kind: formText(fd, "kind") as PrinterKind,
    stationId: formText(fd, "stationId") || null,
    paperWidthMm: formNumberOr(fd, "paperWidthMm", 80),
    autoPrintTickets: formBool(fd, "autoPrintTickets"),
    active: fd.has("active") ? formBool(fd, "active") : true,
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Printer saved." };
});

export const printTestPageAction = staffFormAction("printing.printTestPageAction", async (ctx, fd) => {
  await printTestPage(ctx, formText(fd, "branchId"), formText(fd, "printerId"));
  revalidatePath(PATH);
  return { status: "ok", message: "Test page queued. Open it from the list below, or wait for the bridge to print it." };
});

export const printReceiptAction = staffFormAction<{ jobId: string }>("printing.printReceiptAction", async (ctx, fd) => {
  const { jobId } = await printReceipt(ctx, formText(fd, "billId"), formText(fd, "printerId") || undefined);
  return { status: "ok", message: "Ready to print.", data: { jobId } };
});

export const markPrintedAction = staffFormAction("printing.markPrintedAction", async (ctx, fd) => {
  await markPrintJob(ctx, formText(fd, "jobId"), { ok: formText(fd, "ok") !== "no", error: formText(fd, "error") || undefined });
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});
