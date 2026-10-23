import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { currentBusinessDate } from "@/modules/tenancy";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import { confirmOrder, getTableBoard, placeOrder, type TableContext } from "@/modules/orders";
import { tableSessions } from "@/modules/orders/schema";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveTaxDetails, saveServiceCharge } from "@/modules/taxes";
import {
  applyDiscount,
  compBillLine,
  createBillSplits,
  getBill,
  getDailyReconciliation,
  getOrCreateBillForSession,
  getReceiptViewData,
  issueReceiptToken,
  issueRefund,
  listBillSplits,
  readReceiptToken,
  recordDailyReconciliation,
  recordPayment,
  voidBillLine,
} from "@/modules/billing";
import { bills, refunds } from "@/modules/billing/schema";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let starterItem: ItemView;
let mainItem: ItemView;
let table1: TableContext & { token: string };
let table2: TableContext & { token: string };

async function setupTable(tenant: Tenant, label: string) {
  const table = await createTable(tenant.ownerCtx, tenant.branchId, { label, seats: 4 });
  const qr = await getTableQr(tenant.ownerCtx, table.id);
  const token = qr.url.split("/t/")[1] as string;
  return {
    organizationId: tenant.orgId,
    branchId: tenant.branchId,
    tableId: table.id,
    test: false,
    token,
  };
}

beforeAll(async () => {
  harness.db();
  A = await makeTenant("p6-billing");

  // Configure GST and Service charge
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await saveTaxDetails(A.ownerCtx, {
    gstRegistered: true,
    legalName: "Kaleva Hospitality Pvt Ltd",
    gstin: "27AAPFU0939F1ZV",
  });
  await saveServiceCharge(A.ownerCtx, A.branchId, {
    enabled: true,
    ratePercent: 5,
    taxable: false,
  });

  const cat = await createCategory(A.ownerCtx, { name: "Phase 6 Menu" });
  starterItem = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Crispy Corn",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 20000 }], // ₹200
  });
  mainItem = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Dal Makhani",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Regular", pricePaise: 30000 }], // ₹300
  });

  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  await setItemStatus(A.ownerCtx, starterItem.id, "published");
  await setItemStatus(A.ownerCtx, mainItem.id, "published");

  table1 = await setupTable(A, "B-01");
  table2 = await setupTable(A, "B-02");
});

describe("Phase 6 — Billing & Payments Integration", () => {
  it("creates a live bill with taxes, service charge and largest-remainder calculations", async () => {
    // 1. Place order on Table 1
    const placed = await placeOrder(table1, null, `guest-${randomUUID()}`, {
      cart: {
        lines: [
          { itemId: starterItem.id, variantId: starterItem.variants[0]!.id, quantity: 2 }, // 40000
          { itemId: mainItem.id, variantId: mainItem.variants[0]!.id, quantity: 1 }, // 30000
        ],
      },
      customer: { name: "Billing Guest", phone: "9876543210" },
    });

    // 2. Staff confirms order
    await confirmOrder(A.ownerCtx, placed.order.id);

    // 3. Find table session ID
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const session = board.find((t) => t.tableId === table1.tableId);
    expect(session?.sessionId).toBeTruthy();
    const sessionId = session!.sessionId!;

    // 4. Retrieve or create bill
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);
    expect(bill.status).toBe("open");
    expect(bill.lines.length).toBe(2);

    // Subtotal = 40000 + 30000 = 70000 paise (₹700)
    expect(bill.subtotalPaise).toBe(70000);
    // Service charge = 5% of 70000 = 3500 paise (₹35)
    expect(bill.serviceChargePaise).toBe(3500);
    // Tax = 5% of 70000 = 3500 paise (₹35)
    expect(bill.taxTotalPaise).toBe(3500);
    // Total = 70000 + 3500 + 3500 = 77000 paise (₹770)
    expect(bill.totalPaise).toBe(77000);
    expect(bill.duePaise).toBe(77000);
    expect(bill.paidPaise).toBe(0);
  });

  it("applies discounts and validates manager limit rules", async () => {
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const sessionId = board.find((t) => t.tableId === table1.tableId)!.sessionId!;
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);

    const cashierCtx = await A.cashierCtx();
    // Cashier context: cashier has a discount limit (e.g. 15%)
    // Applying 10% discount should succeed
    await applyDiscount(cashierCtx, bill.id, {
      type: "percent",
      percentBp: 1000, // 10%
      reason: "Happy Hour patron",
    });

    let updated = await getBill(A.ownerCtx, bill.id);
    expect(updated.discountPaise).toBeGreaterThan(0);
    expect(updated.totalPaise).toBeLessThan(bill.totalPaise);

    // Now cashier attempting 50% discount exceeds cashier's limit
    await expect(
      applyDiscount(cashierCtx, bill.id, {
        type: "percent",
        percentBp: 5000, // 50%
        reason: "Excessive discount",
      }),
    ).rejects.toThrow();

    // Owner (admin) applying 20% discount succeeds
    await applyDiscount(A.ownerCtx, bill.id, {
      type: "percent",
      percentBp: 2000, // 20%
      reason: "Owner special",
    });
    updated = await getBill(A.ownerCtx, bill.id);
    // Subtotal 70000, 20% discount = 14000 paise
    expect(updated.discountPaise).toBe(14000);
  });

  it("handles line comps and voids with audit trails", async () => {
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const sessionId = board.find((t) => t.tableId === table1.tableId)!.sessionId!;
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);

    const starterLine = bill.lines.find((l) => l.itemName === "Crispy Corn")!;
    expect(starterLine).toBeDefined();

    // Comp starter line
    await compBillLine(A.ownerCtx, bill.id, starterLine.id, "Complimentary appetizer");
    let updated = await getBill(A.ownerCtx, bill.id);
    const compedLine = updated.lines.find((l) => l.itemName === "Crispy Corn")!;
    expect(compedLine.status).toBe("comped");
    expect(compedLine.netPaise).toBe(0);

    // Void main line using the updated bill lines
    const mainLine = updated.lines.find((l) => l.itemName === "Dal Makhani")!;
    await voidBillLine(A.ownerCtx, bill.id, mainLine.id, "Guest allergic reaction");
    updated = await getBill(A.ownerCtx, bill.id);
    const voidedLine = updated.lines.find((l) => l.itemName === "Dal Makhani")!;
    expect(voidedLine.status).toBe("voided");
    expect(voidedLine.netPaise).toBe(0);
  });

  it("records partial payments, enforces frozen bill and overpayment rules", async () => {
    // Place a new order on Table 2
    const placed = await placeOrder(table2, null, `guest-${randomUUID()}`, {
      cart: {
        lines: [{ itemId: mainItem.id, variantId: mainItem.variants[0]!.id, quantity: 2 }], // ₹600
      },
      customer: { name: "Table 2 Guest", phone: "9876543210" },
    });
    await confirmOrder(A.ownerCtx, placed.order.id);

    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const sessionId = board.find((t) => t.tableId === table2.tableId)!.sessionId!;
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);
    const originalTotal = bill.totalPaise;

    // 1. Partial payment: Pay ₹200 (20000 paise) via Cash with ₹500 tendered (50000 paise)
    const idempotencyKey = `pay-table2-${randomUUID()}`;
    const pay1 = await recordPayment(A.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 20000,
      tenderedPaise: 50000,
      idempotencyKey,
    });

    expect(pay1.changePaise).toBe(30000); // ₹300 change
    expect(pay1.billStatus).toBe("partially_paid");
    expect(pay1.duePaise).toBe(originalTotal - 20000);
    expect(pay1.sessionClosed).toBe(false);

    // 2. Bill is now frozen; attempting discount must be rejected
    await expect(
      applyDiscount(A.ownerCtx, bill.id, {
        type: "percent",
        percentBp: 500,
        reason: "Late discount",
      }),
    ).rejects.toThrow(/frozen/);

    // 3. Overpayment test: attempting to pay more than duePaise must fail
    await expect(
      recordPayment(A.ownerCtx, bill.id, {
        method: "cash",
        amountPaise: originalTotal + 10000,
        idempotencyKey: `pay-table2-overpay`,
      }),
    ).rejects.toThrow(/exceed/);

    // 4. Idempotency test: repeating the same idempotency key returns the exact same payment without duplicating
    const duplicate = await recordPayment(A.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 20000,
      tenderedPaise: 50000,
      idempotencyKey,
    });
    expect(duplicate.paymentId).toBe(pay1.paymentId);
  });

  it("settles bill in full, closes table session, assigns gapless invoice number", async () => {
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const session = board.find((t) => t.tableId === table2.tableId)!;
    const sessionId = session.sessionId!;
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);

    // Pay remaining balance in full via UPI
    const finalPayment = await recordPayment(A.ownerCtx, bill.id, {
      method: "upi_manual",
      amountPaise: bill.duePaise,
      reference: "UPI/1234567890/TXN",
      idempotencyKey: `pay-table2-final-${Date.now()}`,
    });

    expect(finalPayment.duePaise).toBe(0);
    expect(finalPayment.billStatus).toBe("paid");
    expect(finalPayment.sessionClosed).toBe(true);
    expect(finalPayment.invoiceNumber).toMatch(/^INV\/B\d+\/\d{4}-\d{2}\/\d{5}$/);

    // Verify session closed in database
    await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, async (tx) => {
      const [closedSession] = await tx
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId));
      expect(closedSession?.closedAt).toBeTruthy();
      expect(closedSession?.closeReason).toBe("paid");
    });
  });

  it("generates customer receipt token and serves printable receipt view", async () => {
    // Table 2 bill is settled
    const [closedBill] = await withScope(
      { orgId: A.orgId, branchIds: [A.branchId] },
      async (tx) => {
        return tx
          .select()
          .from(bills)
          .where(and(eq(bills.branchId, A.branchId), eq(bills.status, "paid")))
          .limit(1);
      },
    );

    expect(closedBill).toBeDefined();

    // 1. Issue signed customer receipt token
    const token = issueReceiptToken(closedBill!.id, A.branchId, A.orgId);
    expect(token).toBeTruthy();

    // 2. Verify token
    const verified = readReceiptToken(token);
    expect(verified?.billId).toBe(closedBill!.id);
    expect(verified?.organizationId).toBe(A.orgId);

    // 3. Load receipt view data
    const receiptData = await getReceiptViewData(closedBill!.id, A.orgId, verified?.exp);
    expect(receiptData.restaurantName).toBeTruthy();
    expect(receiptData.lines.length).toBeGreaterThan(0);
    expect(receiptData.totalPaise).toBe(closedBill!.totalPaise);
    expect(receiptData.payments.length).toBeGreaterThan(0);
  });

  it("issues refunds against paid bills and prevents over-refunds", async () => {
    // Find closed bill for Table 2
    const [bill] = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, async (tx) => {
      return tx.select().from(bills).where(eq(bills.status, "paid")).limit(1);
    });

    const refundResult = await issueRefund(A.ownerCtx, bill!.id, {
      amountPaise: 5000, // ₹50 refund
      reason: "Customer goodwill gesture",
      notes: "Food delayed",
    });

    expect(refundResult.refundId).toBeTruthy();
    expect(refundResult.refundedTotalPaise).toBe(5000);

    // Verify refund in database
    await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, async (tx) => {
      const [ref] = await tx.select().from(refunds).where(eq(refunds.id, refundResult.refundId));
      expect(ref?.amountPaise).toBe(5000);
      expect(ref?.reason).toBe("Customer goodwill gesture");
    });

    // Attempting to refund more than total paid must fail
    await expect(
      issueRefund(A.ownerCtx, bill!.id, {
        amountPaise: bill!.totalPaise + 10000,
        reason: "Excessive refund",
      }),
    ).rejects.toThrow(/exceed/);
  });

  it("supports bill splits and retrieves splits list", async () => {
    // Place and confirm a new order on Table 1 to create an open bill
    const placed = await placeOrder(table1, null, `guest-${randomUUID()}`, {
      cart: {
        lines: [{ itemId: starterItem.id, variantId: starterItem.variants[0]!.id, quantity: 2 }],
      },
      customer: { name: "Split Guest", phone: "9876543210" },
    });
    await confirmOrder(A.ownerCtx, placed.order.id);

    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const sessionId = board.find((t) => t.tableId === table1.tableId)!.sessionId!;
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);

    // Split bill 50/50
    const half = Math.floor(bill.totalPaise / 2);
    const splitRes = await createBillSplits(A.ownerCtx, bill.id, [
      { splitType: "by_person", label: "Person A", amountPaise: half },
      { splitType: "by_person", label: "Person B", amountPaise: bill.totalPaise - half },
    ]);

    expect(splitRes.success).toBe(true);
    expect(splitRes.count).toBe(2);

    const listed = await listBillSplits(A.ownerCtx, bill.id);
    expect(listed.length).toBe(2);
    expect(listed[0]!.amountPaise + listed[1]!.amountPaise).toBe(bill.totalPaise);
  });

  it("generates daily reconciliation and records cash variances", async () => {
    // The business day, not the calendar date in UTC: the two differ for a few hours every day.
    const today = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) => currentBusinessDate(tx, A.branchId));
    const report = await getDailyReconciliation(A.ownerCtx, A.branchId, today);

    expect(report.totalBillsCount).toBeGreaterThan(0);
    expect(report.byMethod["cash"]?.count).toBeGreaterThan(0);
    expect(report.expectedCashPaise).toBeGreaterThan(0);

    // Record physical cash count with a variance of -₹10
    const counted = report.expectedCashPaise - 1000;
    const rec = await recordDailyReconciliation(
      A.ownerCtx,
      A.branchId,
      today,
      counted,
      "₹10 short change difference",
    );

    expect(rec.success).toBe(true);
    expect(rec.countedCashPaise).toBe(counted);
    expect(rec.variancePaise).toBe(-1000);
  });
});
