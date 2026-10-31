import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import {
  addMovement,
  applyReceiptCost,
  ingredients,
  milliToDecimal,
  parseMilli,
  readBackOfficeSettings,
  toMilli,
} from "@/modules/inventory";
import { requireEntitlement } from "@/modules/subscriptions";
import { assertBranchVisible } from "@/modules/tenancy";
import {
  purchaseOrderCounters,
  purchaseOrderLines,
  purchaseOrders,
  supplierInvoices,
  suppliers,
  type PoStatus,
} from "./schema";

/**
 * Suppliers and purchase orders (Tech_9.2, PRD_9.2, UX_9.2). Draft, Sent, Received. Receiving
 * writes stock movements and updates the average cost, so every unit that arrives can be traced to
 * its order. A purchase above the restaurant's limit needs an Admin to send it.
 */
async function needManage(ctx: TenantContext, branchId?: string): Promise<void> {
  if (!can(ctx, "purchases.manage", branchId ? { branchId } : undefined)) {
    throw AppError.forbidden("You do not have permission to manage purchases.");
  }
  await requireEntitlement(ctx, "inventory", branchId);
}

async function needView(ctx: TenantContext, branchId?: string): Promise<void> {
  if (!can(ctx, "inventory.view", branchId ? { branchId } : undefined)) {
    throw AppError.forbidden("You do not have permission to see purchases.");
  }
  await requireEntitlement(ctx, "inventory", branchId);
}

/* ---------- Suppliers ---------- */

export type SupplierInput = {
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  notes?: string;
};
export type SupplierView = SupplierInput & { id: string; active: boolean };

function cleanSupplier(input: SupplierInput): SupplierInput {
  const name = input.name?.trim() ?? "";
  if (name.length < 2 || name.length > 100) {
    throw AppError.validation("Enter the supplier's name, 2 to 100 characters.", { name: ["Enter the supplier's name, 2 to 100 characters."] });
  }
  const email = input.email?.trim() || undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw AppError.validation("That email address does not look right.", { email: ["That email address does not look right."] });
  }
  const gstin = input.gstin?.trim().toUpperCase() || undefined;
  if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    throw AppError.validation("That GSTIN does not look right.", { gstin: ["That GSTIN does not look right."] });
  }
  return {
    name,
    contactName: input.contactName?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    email,
    gstin,
    notes: input.notes?.trim() || undefined,
  };
}

export const listSuppliers = defineService(
  "purchasing.listSuppliers",
  async (ctx: TenantContext): Promise<SupplierView[]> => {
    await needView(ctx);
    return forTenant(ctx, async (tx) => {
      const rows = await tx.select().from(suppliers).orderBy(asc(suppliers.name));
      return rows.map((s) => ({
        id: s.id,
        name: s.name,
        contactName: s.contactName ?? undefined,
        phone: s.phone ?? undefined,
        email: s.email ?? undefined,
        gstin: s.gstin ?? undefined,
        notes: s.notes ?? undefined,
        active: s.active,
      }));
    });
  },
);

export const createSupplier = defineService(
  "purchasing.createSupplier",
  async (ctx: TenantContext, input: SupplierInput): Promise<{ id: string }> => {
    await needManage(ctx);
    const clean = cleanSupplier(input);
    return forTenant(ctx, async (tx) => {
      const dup = await tx.select({ id: suppliers.id }).from(suppliers).where(sql`lower(${suppliers.name}) = lower(${clean.name})`).limit(1);
      if (dup.length > 0) {
        throw AppError.validation("There is already a supplier with that name.", { name: ["There is already a supplier with that name."] });
      }
      const [row] = await tx
        .insert(suppliers)
        .values({ organizationId: ctx.orgId, ...clean })
        .returning({ id: suppliers.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "supplier.created",
        entity: { type: "supplier", id: row.id },
        after: { name: clean.name },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id };
    });
  },
);

export const updateSupplier = defineService(
  "purchasing.updateSupplier",
  async (ctx: TenantContext, supplierId: string, input: SupplierInput & { active?: boolean }): Promise<void> => {
    await needManage(ctx);
    const clean = cleanSupplier(input);
    return forTenant(ctx, async (tx) => {
      const updated = await tx
        .update(suppliers)
        .set({
          ...clean,
          contactName: clean.contactName ?? null,
          phone: clean.phone ?? null,
          email: clean.email ?? null,
          gstin: clean.gstin ?? null,
          notes: clean.notes ?? null,
          ...(input.active === undefined ? {} : { active: input.active }),
          updatedAt: new Date(),
        })
        .where(eq(suppliers.id, supplierId))
        .returning({ id: suppliers.id });
      if (updated.length === 0) throw AppError.notFound("Supplier not found.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "supplier.updated",
        entity: { type: "supplier", id: supplierId },
        after: { name: clean.name, active: input.active },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/* ---------- Purchase orders ---------- */

export type PoLineInput = { ingredientId: string; quantity: number; unitCostPaise: number };
export type PoLineView = {
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: string;
  orderedMilli: number;
  receivedMilli: number;
  unitCostPaise: number;
};
export type PoView = {
  id: string;
  poNumber: string;
  status: PoStatus;
  branchId: string;
  supplierId: string;
  supplierName: string;
  expectedOn: string | null;
  notes: string | null;
  totalPaise: number;
  createdAt: Date;
  sentAt: Date | null;
  receivedAt: Date | null;
  lines: PoLineView[];
};

function lineTotal(milli: number, unitCostPaise: number): number {
  return Math.round((milli * unitCostPaise) / 1000);
}

function validateLines(lines: PoLineInput[]) {
  if (lines.length === 0) throw AppError.validation("Add at least one item.");
  if (lines.length > 100) throw AppError.validation("An order can have at most 100 items.");
  const seen = new Set<string>();
  return lines.map((l) => {
    const milli = toMilli(l.quantity);
    const cost = Math.round(l.unitCostPaise);
    if (!Number.isFinite(l.quantity) || milli <= 0) throw AppError.validation("Enter a quantity greater than zero for every item.");
    if (!Number.isFinite(cost) || cost < 0) throw AppError.validation("Enter the cost of one unit for every item.");
    if (seen.has(l.ingredientId)) throw AppError.validation("Each item can appear once on an order.");
    seen.add(l.ingredientId);
    return { ingredientId: l.ingredientId, milli, cost };
  });
}

async function nextPoNumber(tx: Tx, organizationId: string): Promise<string> {
  await tx.insert(purchaseOrderCounters).values({ organizationId, lastNumber: 0 }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(purchaseOrderCounters)
    .where(eq(purchaseOrderCounters.organizationId, organizationId))
    .for("update");
  if (!row) throw new Error("Purchase order counter is missing");
  const next = row.lastNumber + 1;
  await tx
    .update(purchaseOrderCounters)
    .set({ lastNumber: next, updatedAt: new Date() })
    .where(eq(purchaseOrderCounters.organizationId, organizationId));
  return `PO-${String(next).padStart(4, "0")}`;
}

async function loadPo(tx: Tx, poId: string): Promise<PoView | null> {
  const [po] = await tx
    .select({ po: purchaseOrders, supplierName: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.id, poId))
    .limit(1);
  if (!po) return null;
  const lines = await tx
    .select({ l: purchaseOrderLines, name: ingredients.name, unit: ingredients.unit })
    .from(purchaseOrderLines)
    .innerJoin(ingredients, eq(ingredients.id, purchaseOrderLines.ingredientId))
    .where(eq(purchaseOrderLines.purchaseOrderId, poId))
    .orderBy(asc(purchaseOrderLines.createdAt));
  return {
    id: po.po.id,
    poNumber: po.po.poNumber,
    status: po.po.status as PoStatus,
    branchId: po.po.branchId,
    supplierId: po.po.supplierId,
    supplierName: po.supplierName,
    expectedOn: po.po.expectedOn,
    notes: po.po.notes,
    totalPaise: po.po.totalPaise,
    createdAt: po.po.createdAt,
    sentAt: po.po.sentAt,
    receivedAt: po.po.receivedAt,
    lines: lines.map(({ l, name, unit }) => ({
      id: l.id,
      ingredientId: l.ingredientId,
      ingredientName: name,
      unit,
      orderedMilli: parseMilli(l.quantityOrdered),
      receivedMilli: parseMilli(l.quantityReceived),
      unitCostPaise: l.unitCostPaise,
    })),
  };
}

export const createPurchaseOrder = defineService(
  "purchasing.createPurchaseOrder",
  async (
    ctx: TenantContext,
    branchId: string,
    input: { supplierId: string; expectedOn?: string; notes?: string; lines: PoLineInput[] },
  ): Promise<{ id: string; poNumber: string }> => {
    await needManage(ctx, branchId);
    const lines = validateLines(input.lines);
    if (input.expectedOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.expectedOn)) {
      throw AppError.validation("Enter the expected date as a date.");
    }
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [supplier] = await tx.select({ id: suppliers.id, active: suppliers.active }).from(suppliers).where(eq(suppliers.id, input.supplierId)).limit(1);
      if (!supplier) throw AppError.notFound("Supplier not found.");
      if (!supplier.active) throw AppError.rule("This supplier is switched off.");
      const found = await tx.select({ id: ingredients.id }).from(ingredients).where(inArray(ingredients.id, lines.map((l) => l.ingredientId)));
      if (found.length !== lines.length) throw AppError.notFound("One of the stock items was not found.");

      const poNumber = await nextPoNumber(tx, ctx.orgId);
      const total = lines.reduce((s, l) => s + lineTotal(l.milli, l.cost), 0);
      const [po] = await tx
        .insert(purchaseOrders)
        .values({
          organizationId: ctx.orgId,
          branchId,
          supplierId: input.supplierId,
          poNumber,
          expectedOn: input.expectedOn ?? null,
          notes: input.notes?.trim() || null,
          totalPaise: total,
          createdById: ctx.userId,
        })
        .returning({ id: purchaseOrders.id });
      if (!po) throw new Error("Insert returned no row");
      await tx.insert(purchaseOrderLines).values(
        lines.map((l) => ({
          organizationId: ctx.orgId,
          branchId,
          purchaseOrderId: po.id,
          ingredientId: l.ingredientId,
          quantityOrdered: milliToDecimal(l.milli),
          unitCostPaise: l.cost,
        })),
      );
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "purchase_order.created",
        entity: { type: "purchase_order", id: po.id },
        after: { poNumber, totalPaise: total, lines: lines.length },
        requestId: ctx.requestId ?? null,
      });
      return { id: po.id, poNumber };
    });
  },
);

export const listPurchaseOrders = defineService(
  "purchasing.listPurchaseOrders",
  async (ctx: TenantContext, branchId: string, status?: PoStatus): Promise<Omit<PoView, "lines">[]> => {
    await needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select({ po: purchaseOrders, supplierName: suppliers.name })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
        .where(status ? and(eq(purchaseOrders.branchId, branchId), eq(purchaseOrders.status, status)) : eq(purchaseOrders.branchId, branchId))
        .orderBy(desc(purchaseOrders.createdAt))
        .limit(100);
      return rows.map(({ po, supplierName }) => ({
        id: po.id,
        poNumber: po.poNumber,
        status: po.status as PoStatus,
        branchId: po.branchId,
        supplierId: po.supplierId,
        supplierName,
        expectedOn: po.expectedOn,
        notes: po.notes,
        totalPaise: po.totalPaise,
        createdAt: po.createdAt,
        sentAt: po.sentAt,
        receivedAt: po.receivedAt,
      }));
    });
  },
);

export const getPurchaseOrder = defineService(
  "purchasing.getPurchaseOrder",
  async (ctx: TenantContext, poId: string): Promise<PoView> => {
    await needView(ctx);
    return forTenant(ctx, async (tx) => {
      const po = await loadPo(tx, poId);
      if (!po) throw AppError.notFound("Purchase order not found.");
      if (!can(ctx, "inventory.view", { branchId: po.branchId })) throw AppError.notFound("Purchase order not found.");
      return po;
    });
  },
);

async function lockPo(tx: Tx, ctx: TenantContext, poId: string) {
  const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId)).for("update");
  if (!po || !can(ctx, "purchases.manage", { branchId: po.branchId })) throw AppError.notFound("Purchase order not found.");
  await assertBranchVisible(tx, po.branchId);
  return po;
}

/** Draft to Sent. A purchase above the restaurant's limit needs an Admin. */
export const sendPurchaseOrder = defineService(
  "purchasing.sendPurchaseOrder",
  async (ctx: TenantContext, poId: string): Promise<void> => {
    await needManage(ctx);
    return forTenant(ctx, async (tx) => {
      const po = await lockPo(tx, ctx, poId);
      if (po.status !== "draft") throw AppError.rule("Only a draft order can be sent.");
      const settings = await readBackOfficeSettings(tx, ctx.orgId);
      if (settings.purchaseApprovalAbovePaise !== null && po.totalPaise > settings.purchaseApprovalAbovePaise && ctx.kind !== "admin") {
        throw AppError.forbidden("This order is above the limit. An Admin has to send it.");
      }
      await tx.update(purchaseOrders).set({ status: "sent", sentAt: new Date(), updatedAt: new Date() }).where(eq(purchaseOrders.id, poId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: po.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "purchase_order.sent",
        entity: { type: "purchase_order", id: poId },
        after: { poNumber: po.poNumber, totalPaise: po.totalPaise },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const cancelPurchaseOrder = defineService(
  "purchasing.cancelPurchaseOrder",
  async (ctx: TenantContext, poId: string, reason: string): Promise<void> => {
    await needManage(ctx);
    const why = reason?.trim() ?? "";
    if (why.length < 3) throw AppError.validation("Say why, in a few words.", { reason: ["Say why, in a few words."] });
    return forTenant(ctx, async (tx) => {
      const po = await lockPo(tx, ctx, poId);
      if (po.status !== "draft" && po.status !== "sent") {
        throw AppError.rule("An order that has been received, even in part, cannot be cancelled.");
      }
      await tx.update(purchaseOrders).set({ status: "cancelled", cancelledAt: new Date(), updatedAt: new Date() }).where(eq(purchaseOrders.id, poId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: po.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "purchase_order.cancelled",
        entity: { type: "purchase_order", id: poId },
        reason: why,
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export type ReceiptLineInput = { lineId: string; quantity: number; unitCostPaise?: number };

/**
 * Records what arrived (UX_9.2.1). The cost that counts is the one on the delivery, which can differ
 * from the order. Nothing can be received beyond what was ordered. `closeShort` ends the order with
 * what has arrived so far.
 */
export const receivePurchaseOrder = defineService(
  "purchasing.receivePurchaseOrder",
  async (
    ctx: TenantContext,
    poId: string,
    lines: ReceiptLineInput[],
    options: { closeShort?: boolean } = {},
  ): Promise<{ status: PoStatus }> => {
    await needManage(ctx);
    return forTenant(ctx, async (tx) => {
      const po = await lockPo(tx, ctx, poId);
      if (po.status !== "sent" && po.status !== "partially_received") {
        throw AppError.rule("Only an order that was sent can be received.");
      }
      const current = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, poId)).for("update");
      const byId = new Map(current.map((l) => [l.id, l]));
      let anyReceived = false;
      for (const input of lines) {
        const line = byId.get(input.lineId);
        if (!line) throw AppError.notFound("One of the lines is not on this order.");
        const milli = toMilli(input.quantity);
        if (!Number.isFinite(input.quantity) || milli < 0) throw AppError.validation("Enter what arrived, or zero.");
        if (milli === 0) continue;
        const ordered = parseMilli(line.quantityOrdered);
        const received = parseMilli(line.quantityReceived);
        if (received + milli > ordered) {
          throw AppError.rule("That is more than was ordered. Receive up to the ordered quantity.");
        }
        const cost = Math.round(input.unitCostPaise ?? line.unitCostPaise);
        if (!Number.isFinite(cost) || cost < 0) throw AppError.validation("Enter the cost of one unit.");
        await applyReceiptCost(tx, line.ingredientId, milli, cost);
        await addMovement(tx, {
          organizationId: ctx.orgId,
          branchId: po.branchId,
          ingredientId: line.ingredientId,
          quantityMilli: milli,
          reason: "purchase_receipt",
          referenceType: "purchase_order",
          referenceId: poId,
          unitCostPaise: cost,
          note: `Received against ${po.poNumber}`,
          createdById: ctx.userId,
        });
        await tx
          .update(purchaseOrderLines)
          .set({ quantityReceived: milliToDecimal(received + milli), updatedAt: new Date() })
          .where(eq(purchaseOrderLines.id, line.id));
        line.quantityReceived = milliToDecimal(received + milli);
        anyReceived = true;
      }
      if (!anyReceived && !options.closeShort) throw AppError.validation("Enter what arrived.");

      const complete = current.every((l) => parseMilli(l.quantityReceived) >= parseMilli(l.quantityOrdered));
      const status: PoStatus = complete || options.closeShort ? "received" : "partially_received";
      await tx
        .update(purchaseOrders)
        .set({ status, receivedAt: status === "received" ? new Date() : null, updatedAt: new Date() })
        .where(eq(purchaseOrders.id, poId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: po.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "purchase_order.received",
        entity: { type: "purchase_order", id: poId },
        after: { status, shortClosed: !!options.closeShort && !complete },
        requestId: ctx.requestId ?? null,
      });
      return { status };
    });
  },
);

/* ---------- Supplier invoices ---------- */

export type SupplierInvoiceView = {
  id: string;
  supplierId: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  amountPaise: number;
  status: string;
  purchaseOrderId: string | null;
};

export const recordSupplierInvoice = defineService(
  "purchasing.recordSupplierInvoice",
  async (
    ctx: TenantContext,
    branchId: string,
    input: { supplierId: string; purchaseOrderId?: string; invoiceNumber: string; invoiceDate: string; dueDate?: string; amountPaise: number },
  ): Promise<{ id: string }> => {
    await needManage(ctx, branchId);
    const number = input.invoiceNumber?.trim() ?? "";
    if (number.length < 1 || number.length > 60) throw AppError.validation("Enter the invoice number.", { invoiceNumber: ["Enter the invoice number."] });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate)) throw AppError.validation("Enter the invoice date.", { invoiceDate: ["Enter the invoice date."] });
    if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw AppError.validation("Enter the due date as a date.");
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw AppError.validation("Enter the invoice amount.", { amount: ["Enter the invoice amount."] });
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [supplier] = await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, input.supplierId)).limit(1);
      if (!supplier) throw AppError.notFound("Supplier not found.");
      if (input.purchaseOrderId) {
        const [po] = await tx.select({ id: purchaseOrders.id, branchId: purchaseOrders.branchId, supplierId: purchaseOrders.supplierId }).from(purchaseOrders).where(eq(purchaseOrders.id, input.purchaseOrderId)).limit(1);
        if (!po || po.branchId !== branchId || po.supplierId !== input.supplierId) {
          throw AppError.notFound("Purchase order not found for this supplier and outlet.");
        }
      }
      try {
        const [row] = await tx
          .insert(supplierInvoices)
          .values({
            organizationId: ctx.orgId,
            branchId,
            supplierId: input.supplierId,
            purchaseOrderId: input.purchaseOrderId ?? null,
            invoiceNumber: number,
            invoiceDate: input.invoiceDate,
            dueDate: input.dueDate ?? null,
            amountPaise: input.amountPaise,
          })
          .returning({ id: supplierInvoices.id });
        if (!row) throw new Error("Insert returned no row");
        await audit(tx, {
          organizationId: ctx.orgId,
          branchId,
          actor: { type: "staff", id: ctx.userId },
          action: "supplier_invoice.recorded",
          entity: { type: "supplier_invoice", id: row.id },
          after: { invoiceNumber: number, amountPaise: input.amountPaise },
          requestId: ctx.requestId ?? null,
        });
        return { id: row.id };
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw AppError.validation("That invoice number is already recorded for this supplier.", { invoiceNumber: ["That invoice number is already recorded for this supplier."] });
      }
    });
  },
);

export const listSupplierInvoices = defineService(
  "purchasing.listSupplierInvoices",
  async (ctx: TenantContext, branchId: string): Promise<SupplierInvoiceView[]> => {
    await needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select({ i: supplierInvoices, supplierName: suppliers.name })
        .from(supplierInvoices)
        .innerJoin(suppliers, eq(suppliers.id, supplierInvoices.supplierId))
        .where(eq(supplierInvoices.branchId, branchId))
        .orderBy(desc(supplierInvoices.invoiceDate), desc(supplierInvoices.createdAt))
        .limit(100);
      return rows.map(({ i, supplierName }) => ({
        id: i.id,
        supplierId: i.supplierId,
        supplierName,
        invoiceNumber: i.invoiceNumber,
        invoiceDate: i.invoiceDate,
        dueDate: i.dueDate,
        amountPaise: i.amountPaise,
        status: i.status,
        purchaseOrderId: i.purchaseOrderId,
      }));
    });
  },
);

export const markSupplierInvoicePaid = defineService(
  "purchasing.markSupplierInvoicePaid",
  async (ctx: TenantContext, invoiceId: string): Promise<void> => {
    await needManage(ctx);
    return forTenant(ctx, async (tx) => {
      const [inv] = await tx.select().from(supplierInvoices).where(eq(supplierInvoices.id, invoiceId)).for("update");
      if (!inv || !can(ctx, "purchases.manage", { branchId: inv.branchId })) throw AppError.notFound("Invoice not found.");
      if (inv.status === "paid") return;
      await tx.update(supplierInvoices).set({ status: "paid", paidAt: new Date(), updatedAt: new Date() }).where(eq(supplierInvoices.id, invoiceId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: inv.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "supplier_invoice.paid",
        entity: { type: "supplier_invoice", id: invoiceId },
        after: { amountPaise: inv.amountPaise },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);
