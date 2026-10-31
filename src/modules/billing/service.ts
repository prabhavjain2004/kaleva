import { and, asc, eq, inArray, not, notExists, notInArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { branchSettings } from "@/modules/tenancy/schema";
import { serviceChargeSettings } from "@/modules/taxes/schema";
import { orders, orderLines, tableSessions } from "@/modules/orders/schema";
import { calculateBill, type BillingLineInput, type BillDiscountInput } from "./calc";
import {
  bills,
  billLines,
  billAdjustments,
  payments,
  refunds,
  billSplits,
  type BillStatus,
  type TaxBreakupItem,
  type ModifierSnapshot,
} from "./schema";

export type BillDetailView = {
  id: string;
  organizationId: string;
  branchId: string;
  tableSessionId: string;
  billNumber: number;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  status: BillStatus;
  pricingMode: "tax_exclusive" | "tax_inclusive";
  subtotalPaise: number;
  discountPaise: number;
  serviceChargePaise: number;
  taxTotalPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  duePaise: number;
  taxBreakup: TaxBreakupItem[];
  frozenAt: string | null;
  paidAt: string | null;
  createdAt: string;
  lines: {
    id: string;
    orderId: string;
    orderLineId: string;
    itemName: string;
    variantName: string;
    quantity: number;
    unitPricePaise: number;
    modifiers: ModifierSnapshot[];
    grossPaise: number;
    discountPaise: number;
    netPaise: number;
    taxRateName: string;
    taxRateBp: number;
    taxPaise: number;
    status: "active" | "comped" | "voided";
    adjustmentReason: string | null;
  }[];
  adjustments: {
    id: string;
    billLineId: string | null;
    type: string;
    percentBp: number | null;
    amountPaise: number;
    reason: string;
    appliedById: string;
    approvedById: string | null;
    createdAt: string;
  }[];
  payments: {
    id: string;
    method: string;
    amountPaise: number;
    tenderedPaise: number | null;
    changePaise: number | null;
    reference: string | null;
    status: string;
    /** Null when the system recorded it (an online payment confirmed by the gateway). */
    recordedById: string | null;
    createdAt: string;
  }[];
  refunds: {
    id: string;
    paymentId: string | null;
    amountPaise: number;
    reason: string;
    notes: string | null;
    issuedById: string;
    createdAt: string;
  }[];
};

/** What a bill's figures are worked out from: the table session, plus what is already paid and refunded on it. */
type BillBasis = {
  id: string | null;
  tableSessionId: string;
  branchId: string;
  paidPaise: number;
  refundedPaise: number;
};

/**
 * Works out a session's bill from its confirmed orders and the adjustments on the bill. Reads only: it is what both the stored
 * bill (`recalculateBillTx`) and the read-only preview (`previewSessionBill`) are built from, so the two cannot disagree.
 * A session with no bill yet has no adjustments.
 */
async function computeBillTx(tx: Tx, bill: BillBasis) {
  // Fetch session orders that are confirmed and not cancelled
  const eligibleOrders = await tx
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.tableSessionId, bill.tableSessionId),
        inArray(orders.status, ["confirmed", "in_preparation", "ready", "served", "settled"]),
      ),
    );

  const orderIds = eligibleOrders.map((o) => o.id);
  const eligibleLines =
    orderIds.length > 0
      ? await tx.select().from(orderLines).where(inArray(orderLines.orderId, orderIds))
      : [];

  // The bill uses the tax and service-charge terms the table's first order was placed under, not whatever the outlet has set
  // now, so an Admin changing them while the table is open cannot make the bill disagree with what the guests were shown.
  // Orders placed later at the same table are priced under the same terms (readSessionPricing in orders/session-pricing.ts,
  // which finds the same order). A session with no order yet has nothing to price, so it falls back to the outlet's settings.
  const [firstOrder] = await tx
    .select({
      pricesIncludeTax: orders.pricesIncludeTax,
      serviceChargeBps: orders.serviceChargeBps,
      serviceChargeTaxable: orders.serviceChargeTaxable,
    })
    .from(orders)
    .where(
      and(
        eq(orders.tableSessionId, bill.tableSessionId),
        notInArray(orders.status, ["rejected", "cancelled"]),
      ),
    )
    .orderBy(asc(orders.placedAt), asc(orders.orderNumber))
    .limit(1);

  let terms: { pricesIncludeTax: boolean; serviceChargeBps: number; serviceChargeTaxable: boolean };
  if (firstOrder) {
    terms = firstOrder;
  } else {
    const [bSettings] = await tx
      .select()
      .from(branchSettings)
      .where(eq(branchSettings.branchId, bill.branchId))
      .limit(1);
    const [scSettings] = await tx
      .select()
      .from(serviceChargeSettings)
      .where(eq(serviceChargeSettings.branchId, bill.branchId))
      .limit(1);
    terms = {
      pricesIncludeTax: bSettings?.pricesIncludeTax ?? false,
      serviceChargeBps: scSettings?.enabled ? scSettings.rateBp : 0,
      serviceChargeTaxable: scSettings?.taxable ?? false,
    };
  }

  const pricingMode = terms.pricesIncludeTax ? "tax_inclusive" : "tax_exclusive";

  // Fetch existing bill adjustments
  const adjustments = bill.id
    ? await tx.select().from(billAdjustments).where(eq(billAdjustments.billId, bill.id))
    : [];

  // Determine line inputs for calc
  const calcInputs: BillingLineInput[] = eligibleLines.map((ol) => {
    const lineAdj = adjustments
      .filter((a) => a.billLineId === ol.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    let status: "active" | "comped" | "voided" = "active";
    let lineDiscountPaise = 0;

    if (lineAdj) {
      if (lineAdj.type === "comp") status = "comped";
      else if (lineAdj.type === "void") status = "voided";
      else lineDiscountPaise = lineAdj.amountPaise;
    }

    const modsTotal = ol.modifiers.reduce((sum: number, m) => sum + (m.pricePaise || 0), 0);

    return {
      id: ol.id,
      itemName: ol.itemName,
      variantName: ol.variantName,
      quantity: ol.quantity,
      unitPricePaise: ol.unitPricePaise,
      modifiersPricePaise: modsTotal,
      taxRateName: "GST",
      taxRateBp: ol.taxRateBps,
      status,
      lineDiscountPaise,
    };
  });

  // Check if there is a bill-level discount adjustment (take latest from append-only table)
  const billDiscountAdj = adjustments
    .filter((a) => a.billLineId === null)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  let billDiscount: BillDiscountInput = null;
  if (billDiscountAdj) {
    if (billDiscountAdj.type === "percent_discount" && billDiscountAdj.percentBp) {
      billDiscount = { type: "percent", percentBp: billDiscountAdj.percentBp };
    } else {
      billDiscount = { type: "amount", amountPaise: billDiscountAdj.amountPaise };
    }
  }

  const calc = calculateBill({
    lines: calcInputs,
    billDiscount,
    pricingMode,
    serviceCharge: {
      enabled: terms.serviceChargeBps > 0,
      rateBp: terms.serviceChargeBps,
      taxable: terms.serviceChargeTaxable,
    },
    paidPaise: bill.paidPaise,
    refundedPaise: bill.refundedPaise,
  });


  return { calc, eligibleLines, adjustments, pricingMode };
}

/**
 * Recalculates an open bill inside a transaction.
 * If frozen, skips recalculation of lines unless forced.
 */
export async function recalculateBillTx(
  tx: Tx,
  billId: string,
  options: { force?: boolean } = {},
): Promise<void> {
  const [bill] = await tx
    .select()
    .from(bills)
    .where(eq(bills.id, billId))
    .for("update");

  if (!bill) {
    throw AppError.notFound("Bill not found.");
  }

  if (bill.status === "void") {
    return;
  }

  if (bill.frozenAt && !options.force) {
    // Bill is frozen by payment: amounts cannot change under cashier
    return;
  }

  const { calc, eligibleLines, adjustments, pricingMode } = await computeBillTx(tx, bill);

  const now = new Date();

  // Re-sync bill_lines. Each line is kept under the same id for as long as its order line is on the bill, so a screen that is
  // already open can still comp or void it after the bill is worked out again (issue #59). Only lines whose order line has
  // left the bill are removed, and only new order lines are inserted.
  const existingLines = await tx.select().from(billLines).where(eq(billLines.billId, billId));
  const existingByOrderLine = new Map(existingLines.map((l) => [l.orderLineId, l]));
  const keptOrderLineIds = new Set(calc.lines.map((cl) => cl.id));
  const goneIds = existingLines.filter((l) => !keptOrderLineIds.has(l.orderLineId)).map((l) => l.id);
  if (goneIds.length > 0) await tx.delete(billLines).where(inArray(billLines.id, goneIds));

  const linesToInsert: (typeof billLines.$inferInsert)[] = [];
  for (const cl of calc.lines) {
    const originalLine = eligibleLines.find((ol) => ol.id === cl.id)!;
    const values = {
      itemName: cl.itemName,
      variantName: cl.variantName,
      quantity: cl.quantity,
      unitPricePaise: cl.unitPricePaise,
      modifiers: originalLine.modifiers.map((m) => ({
        id: m.id,
        name: m.name,
        priceDeltaPaise: m.pricePaise,
      })),
      grossPaise: cl.grossPaise,
      discountPaise: cl.discountPaise,
      netPaise: cl.netPaise,
      taxRateName: cl.taxRateName,
      taxRateBp: cl.taxRateBp,
      taxPaise: cl.taxPaise,
      status: cl.status,
      adjustmentReason:
        adjustments
          .filter((a) => a.billLineId === originalLine.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.reason ?? null,
      updatedAt: now,
    };
    const existing = existingByOrderLine.get(originalLine.id);
    if (existing) {
      await tx.update(billLines).set(values).where(eq(billLines.id, existing.id));
    } else {
      linesToInsert.push({
        ...values,
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        orderId: originalLine.orderId,
        orderLineId: originalLine.id,
        isTest: bill.isTest,
        createdAt: now,
      });
    }
  }
  if (linesToInsert.length > 0) await tx.insert(billLines).values(linesToInsert);

  // Update bill totals
  await tx
    .update(bills)
    .set({
      pricingMode,
      subtotalPaise: calc.subtotalPaise,
      discountPaise: calc.discountPaise,
      serviceChargePaise: calc.serviceChargePaise,
      taxTotalPaise: calc.taxTotalPaise,
      roundOffPaise: calc.roundOffPaise,
      totalPaise: calc.totalPaise,
      duePaise: calc.duePaise,
      taxBreakup: calc.taxBreakup,
      updatedAt: now,
    })
    .where(eq(bills.id, billId));
}

/** True when an order that belongs on the bill has no line on it yet. */
export async function hasOrdersMissingFromBill(
  tx: Tx,
  bill: { id: string; tableSessionId: string },
): Promise<boolean> {
  const [row] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.tableSessionId, bill.tableSessionId),
        inArray(orders.status, ["confirmed", "in_preparation", "ready", "served", "settled"]),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(billLines)
            .where(and(eq(billLines.billId, bill.id), eq(billLines.orderId, orders.id))),
        ),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * A bill that already has a payment is frozen, so a later order at the table would be left off it, and then settled without being
 * charged when the table closes (issue #31). When a frozen bill is missing an order, this works the bill out again, which raises
 * the amount due; what was already paid stays paid. Discounts, comps and voids already on the bill are kept. Returns whether
 * the bill changed. Does nothing to a bill that is not frozen (it is worked out again anyway), is paid or is void.
 */
export async function addLateOrdersToFrozenBillTx(
  tx: Tx,
  bill: typeof bills.$inferSelect,
): Promise<boolean> {
  if (!bill.frozenAt || bill.status === "paid" || bill.status === "void") return false;
  if (!(await hasOrdersMissingFromBill(tx, bill))) return false;
  const before = { totalPaise: bill.totalPaise, duePaise: bill.duePaise };
  await recalculateBillTx(tx, bill.id, { force: true });
  const [after] = await tx.select().from(bills).where(eq(bills.id, bill.id)).limit(1);
  await audit(tx, {
    organizationId: bill.organizationId,
    branchId: bill.branchId,
    actor: { type: "system" },
    action: "bill.orders_added_after_payment",
    entity: { type: "bill", id: bill.id },
    before,
    after: after ? { totalPaise: after.totalPaise, duePaise: after.duePaise } : undefined,
  });
  return true;
}

/**
 * Fetches or creates one live bill for an active table session (Tech_6.2.1, PRD_6.2).
 */
export async function ensureBillTx(tx: Tx, sessionId: string): Promise<string> {
  // 1. Check if an active bill already exists for this session
  const [existingBill] = await tx
    .select()
    .from(bills)
    .where(and(eq(bills.tableSessionId, sessionId), not(eq(bills.status, "void"))))
    .limit(1);

  if (existingBill) {
    await assertBranchVisible(tx, existingBill.branchId);
    // Recalculate bill if not frozen. A frozen bill only changes to take in an order that was left off it (issue #31).
    if (!existingBill.frozenAt) {
      await recalculateBillTx(tx, existingBill.id);
    } else {
      await addLateOrdersToFrozenBillTx(tx, existingBill);
    }
    return existingBill.id;
  }

  // 2. Fetch session
  const [session] = await tx
    .select()
    .from(tableSessions)
    .where(eq(tableSessions.id, sessionId))
    .limit(1);

  if (!session) {
    throw AppError.notFound("Table session not found.");
  }

  await assertBranchVisible(tx, session.branchId);

  // A table staff already closed has nothing left to bill. Opening one here would hand a closed table an invoice, and paying it
  // would overwrite the real close reason (issue #60). A bill that already exists is returned above, so a paid table still shows.
  if (session.status === "closed") {
    throw AppError.rule("This table is already closed, so a bill cannot be opened for it.");
  }

  // Create new bill row
  const now = new Date();
  const [created] = await tx
    .insert(bills)
    .values({
      organizationId: session.organizationId,
      branchId: session.branchId,
      tableSessionId: session.id,
      status: "open",
      // A practice order's bill is practice too, so reports and invoice numbers leave it out (issue #49).
      isTest: session.isTest,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  // Recalculate and populate lines
  await recalculateBillTx(tx, created!.id);
  return created!.id;
}

/**
 * Opens the bill for a table, or brings an open one up to date. This writes (a bill, an audit row, counters), so it runs only from
 * the explicit "Open bill" action and never while a page is being rendered (issue #12). Safe to repeat: there is one live bill
 * per session.
 */
export const getOrCreateBillForSession = defineService(
  "billing.getOrCreateBillForSession",
  async (ctx: TenantContext, sessionId: string): Promise<BillDetailView> => {
    if (!can(ctx, "billing.view")) {
      throw AppError.forbidden("You do not have permission to open bills.");
    }
    return forTenant(ctx, async (tx: Tx) => {
      return await loadBillDetails(tx, await ensureBillTx(tx, sessionId));
    });
  },
);

export type SessionBillPreview = {
  subtotalPaise: number;
  discountPaise: number;
  serviceChargePaise: number;
  taxTotalPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  /** Dishes on the bill, counting each unit. */
  itemCount: number;
  /** False when the table is closed: nothing can be opened for it. */
  canOpen: boolean;
};

export type SessionBillScreen = {
  /** The stored bill, when one has been opened. */
  bill: BillDetailView | null;
  /** True when orders have changed since the stored bill was worked out, so it needs "Open bill" to bring it up to date. */
  stale: boolean;
  /** What the bill would be, when none is open yet. */
  preview: SessionBillPreview | null;
};

/**
 * Reads what the cashier screen shows for a table, and writes nothing (issue #12). With a bill, it is the stored bill plus a flag
 * saying whether the stored totals still match the orders. Without one, it is a preview worked out from the open orders.
 */
export const previewSessionBill = defineService(
  "billing.previewSessionBill",
  async (ctx: TenantContext, sessionId: string): Promise<SessionBillScreen> => {
    if (!can(ctx, "billing.view")) {
      throw AppError.forbidden("You do not have permission to see bills.");
    }
    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(and(eq(bills.tableSessionId, sessionId), not(eq(bills.status, "void"))))
        .limit(1);

      if (bill) {
        await assertBranchVisible(tx, bill.branchId);
        let stale = false;
        if (bill.status !== "paid") {
          if (bill.frozenAt) {
            stale = await hasOrdersMissingFromBill(tx, bill);
          } else {
            const { calc } = await computeBillTx(tx, bill);
            stale = calc.totalPaise !== bill.totalPaise || calc.duePaise !== bill.duePaise;
          }
        }
        return { bill: await loadBillDetails(tx, bill.id), stale, preview: null };
      }

      const [session] = await tx
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .limit(1);
      if (!session) throw AppError.notFound("Table session not found.");
      await assertBranchVisible(tx, session.branchId);

      const { calc } = await computeBillTx(tx, {
        id: null,
        tableSessionId: session.id,
        branchId: session.branchId,
        paidPaise: 0,
        refundedPaise: 0,
      });
      return {
        bill: null,
        stale: false,
        preview: {
          subtotalPaise: calc.subtotalPaise,
          discountPaise: calc.discountPaise,
          serviceChargePaise: calc.serviceChargePaise,
          taxTotalPaise: calc.taxTotalPaise,
          roundOffPaise: calc.roundOffPaise,
          totalPaise: calc.totalPaise,
          itemCount: calc.lines
            .filter((l) => l.status === "active")
            .reduce((sum, l) => sum + l.quantity, 0),
          canOpen: session.status !== "closed",
        },
      };
    });
  },
);

/**
 * Loads bill by bill ID with lines, adjustments, and payments (Tech_6.2.3, UX_6.2.1).
 */
export const getBill = defineService(
  "billing.getBill",
  async (ctx: TenantContext, billId: string): Promise<BillDetailView> => {
    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
      if (!bill) {
        throw AppError.notFound("Bill not found.");
      }
      await assertBranchVisible(tx, bill.branchId);
      return await loadBillDetails(tx, bill.id);
    });
  },
);

/**
 * Gets bill by session ID.
 */
export const getBillBySession = defineService(
  "billing.getBillBySession",
  async (ctx: TenantContext, sessionId: string): Promise<BillDetailView | null> => {
    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(and(eq(bills.tableSessionId, sessionId), not(eq(bills.status, "void"))))
        .limit(1);

      if (!bill) return null;
      await assertBranchVisible(tx, bill.branchId);
      return await loadBillDetails(tx, bill.id);
    });
  },
);

/**
 * Creates split bill parts (Tech_6.4.3, UX_6.4.3).
 */
export const createBillSplits = defineService(
  "billing.createBillSplits",
  async (
    ctx: TenantContext,
    billId: string,
    splits: { splitType: "by_amount" | "by_item" | "by_person"; label: string; amountPaise: number }[],
  ) => {
    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);

      if (bill.status === "paid" || bill.status === "void") {
        throw AppError.rule("Cannot split a settled or voided bill.");
      }

      if (splits.length === 0) {
        throw AppError.validation("Provide at least one split part.");
      }

      const totalSplit = splits.reduce((sum, s) => sum + s.amountPaise, 0);
      if (totalSplit !== bill.totalPaise) {
        throw AppError.rule(
          `The split parts must add up exactly to the bill total (₹${(bill.totalPaise / 100).toFixed(2)}).`,
        );
      }

      // Delete existing splits for this bill
      await tx.delete(billSplits).where(eq(billSplits.billId, billId));

      const rows = splits.map((s) => ({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        splitType: s.splitType,
        label: s.label,
        amountPaise: s.amountPaise,
        status: "pending",
        isTest: bill.isTest,
      }));

      await tx.insert(billSplits).values(rows);

      await audit(tx, {
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.split",
        entity: { type: "bill", id: bill.id },
        after: { splitCount: splits.length, totalSplitPaise: totalSplit },
      });

      return { success: true, count: splits.length };
    });
  },
);

/**
 * Lists bill splits for a bill.
 */
export const listBillSplits = defineService(
  "billing.listBillSplits",
  async (ctx: TenantContext, billId: string) => {
    return forTenant(ctx, async (tx: Tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);

      return await tx.select().from(billSplits).where(eq(billSplits.billId, billId));
    });
  },
);

async function loadBillDetails(tx: Tx, billId: string): Promise<BillDetailView> {
  const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
  if (!bill) throw AppError.notFound("Bill not found.");

  const lines = await tx.select().from(billLines).where(eq(billLines.billId, billId));
  const adjustments = await tx
    .select()
    .from(billAdjustments)
    .where(eq(billAdjustments.billId, billId));
  const billPayments = await tx.select().from(payments).where(eq(payments.billId, billId));
  const billRefunds = await tx.select().from(refunds).where(eq(refunds.billId, billId));

  return {
    id: bill.id,
    organizationId: bill.organizationId,
    branchId: bill.branchId,
    tableSessionId: bill.tableSessionId,
    billNumber: bill.billNumber,
    invoiceNumber: bill.invoiceNumber,
    invoiceDate: bill.invoiceDate,
    status: bill.status as BillStatus,
    pricingMode: bill.pricingMode as "tax_exclusive" | "tax_inclusive",
    subtotalPaise: bill.subtotalPaise,
    discountPaise: bill.discountPaise,
    serviceChargePaise: bill.serviceChargePaise,
    taxTotalPaise: bill.taxTotalPaise,
    roundOffPaise: bill.roundOffPaise,
    totalPaise: bill.totalPaise,
    paidPaise: bill.paidPaise,
    refundedPaise: bill.refundedPaise,
    duePaise: bill.duePaise,
    taxBreakup: bill.taxBreakup,
    frozenAt: bill.frozenAt ? bill.frozenAt.toISOString() : null,
    paidAt: bill.paidAt ? bill.paidAt.toISOString() : null,
    createdAt: bill.createdAt.toISOString(),
    lines: lines.map((l) => ({
      id: l.id,
      orderId: l.orderId,
      orderLineId: l.orderLineId,
      itemName: l.itemName,
      variantName: l.variantName,
      quantity: l.quantity,
      unitPricePaise: l.unitPricePaise,
      modifiers: l.modifiers,
      grossPaise: l.grossPaise,
      discountPaise: l.discountPaise,
      netPaise: l.netPaise,
      taxRateName: l.taxRateName,
      taxRateBp: l.taxRateBp,
      taxPaise: l.taxPaise,
      status: l.status as "active" | "comped" | "voided",
      adjustmentReason: l.adjustmentReason,
    })),
    adjustments: adjustments.map((a) => ({
      id: a.id,
      billLineId: a.billLineId,
      type: a.type,
      percentBp: a.percentBp,
      amountPaise: a.amountPaise,
      reason: a.reason,
      appliedById: a.appliedById,
      approvedById: a.approvedById,
      createdAt: a.createdAt.toISOString(),
    })),
    payments: billPayments.map((p) => ({
      id: p.id,
      method: p.method,
      amountPaise: p.amountPaise,
      tenderedPaise: p.tenderedPaise,
      changePaise: p.changePaise,
      reference: p.reference,
      status: p.status,
      recordedById: p.recordedById,
      createdAt: p.createdAt.toISOString(),
    })),
    refunds: billRefunds.map((r) => ({
      id: r.id,
      paymentId: r.paymentId,
      amountPaise: r.amountPaise,
      reason: r.reason,
      notes: r.notes,
      issuedById: r.issuedById,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
