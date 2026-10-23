"use server";

import { revalidatePath } from "next/cache";
import { formBool, formNumber, formRupees, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  createSupplier,
  markSupplierInvoicePaid,
  receivePurchaseOrder,
  recordSupplierInvoice,
  sendPurchaseOrder,
  updateSupplier,
  type PoLineInput,
  type ReceiptLineInput,
} from "@/modules/purchasing";

const PATH = "/app/purchases";

export const createSupplierAction = staffFormAction("purchasing.createSupplierAction", async (ctx, fd) => {
  await createSupplier(ctx, {
    name: formText(fd, "name"),
    contactName: formText(fd, "contactName"),
    phone: formText(fd, "phone"),
    email: formText(fd, "email"),
    gstin: formText(fd, "gstin"),
    notes: formText(fd, "notes"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Supplier added." };
});

export const updateSupplierAction = staffFormAction("purchasing.updateSupplierAction", async (ctx, fd) => {
  await updateSupplier(ctx, formText(fd, "supplierId"), {
    name: formText(fd, "name"),
    contactName: formText(fd, "contactName"),
    phone: formText(fd, "phone"),
    email: formText(fd, "email"),
    gstin: formText(fd, "gstin"),
    notes: formText(fd, "notes"),
    active: formBool(fd, "active"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});

export const createPurchaseOrderAction = staffFormAction("purchasing.createPurchaseOrderAction", async (ctx, fd) => {
  const lines: PoLineInput[] = [];
  for (let i = 0; i < 12; i += 1) {
    const ingredientId = formText(fd, `ingredient_${i}`);
    if (!ingredientId) continue;
    lines.push({
      ingredientId,
      quantity: formNumber(fd, `quantity_${i}`, "the quantity"),
      unitCostPaise: formRupees(fd, `cost_${i}`, "the cost of one unit") ?? 0,
    });
  }
  const created = await createPurchaseOrder(ctx, formText(fd, "branchId"), {
    supplierId: formText(fd, "supplierId"),
    expectedOn: formText(fd, "expectedOn") || undefined,
    notes: formText(fd, "notes"),
    lines,
  });
  revalidatePath(PATH);
  return { status: "ok", message: `${created.poNumber} created as a draft.` };
});

export const sendPurchaseOrderAction = staffFormAction("purchasing.sendPurchaseOrderAction", async (ctx, fd) => {
  await sendPurchaseOrder(ctx, formText(fd, "poId"));
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${formText(fd, "poId")}`);
  return { status: "ok", message: "Order sent." };
});

export const cancelPurchaseOrderAction = staffFormAction("purchasing.cancelPurchaseOrderAction", async (ctx, fd) => {
  await cancelPurchaseOrder(ctx, formText(fd, "poId"), formText(fd, "reason"));
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${formText(fd, "poId")}`);
  return { status: "ok", message: "Order cancelled." };
});

export const receivePurchaseOrderAction = staffFormAction("purchasing.receivePurchaseOrderAction", async (ctx, fd) => {
  const lines: ReceiptLineInput[] = [];
  for (let i = 0; i < 100; i += 1) {
    const lineId = formText(fd, `line_${i}`);
    if (!lineId) break;
    const raw = formText(fd, `quantity_${i}`).trim();
    if (raw === "") continue;
    const cost = formRupees(fd, `cost_${i}`, "the cost of one unit", { optional: true });
    lines.push({ lineId, quantity: formNumber(fd, `quantity_${i}`, "the quantity"), ...(cost === undefined ? {} : { unitCostPaise: cost }) });
  }
  const result = await receivePurchaseOrder(ctx, formText(fd, "poId"), lines, { closeShort: formBool(fd, "closeShort") });
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${formText(fd, "poId")}`);
  revalidatePath("/app/inventory");
  return { status: "ok", message: result.status === "received" ? "Order received in full." : "Delivery recorded." };
});

export const recordSupplierInvoiceAction = staffFormAction("purchasing.recordSupplierInvoiceAction", async (ctx, fd) => {
  await recordSupplierInvoice(ctx, formText(fd, "branchId"), {
    supplierId: formText(fd, "supplierId"),
    purchaseOrderId: formText(fd, "purchaseOrderId") || undefined,
    invoiceNumber: formText(fd, "invoiceNumber"),
    invoiceDate: formText(fd, "invoiceDate"),
    dueDate: formText(fd, "dueDate") || undefined,
    amountPaise: formRupees(fd, "amount", "the invoice amount") ?? 0,
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Invoice recorded." };
});

export const markSupplierInvoicePaidAction = staffFormAction("purchasing.markSupplierInvoicePaidAction", async (ctx, fd) => {
  await markSupplierInvoicePaid(ctx, formText(fd, "invoiceId"));
  revalidatePath(PATH);
  return { status: "ok", message: "Marked paid." };
});
