import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { addDays, businessDate as businessDateAt } from "@/lib/time";
import {
  bills,
  getOrCreateBillForSession,
  issueRefund,
  payments,
  recordPayment,
  recordPaymentTx,
} from "@/modules/billing";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import { confirmOrder, placeOrder, type TableContext } from "@/modules/orders";
import { tableSessions } from "@/modules/orders/schema";
import {
  closeDay,
  getDailyCloseStatus,
  getDiscountsAndVoidsReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  reopenDay,
} from "@/modules/reports";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import { branches } from "@/modules/tenancy/schema";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Reports and daily close (issues #47, #48, #49). The outlet runs seven or eight hours behind UTC with a 23:59 day cut-off, so its
 * business day is always an earlier date than the UTC day. A report that cuts days at UTC midnight would put every sale on the
 * wrong date, which is the bug being tested. Every dish costs 200 rupees with 5% GST and 5% service charge, prices before tax, so one
 * dish is a bill of 220 rupees (net sales 200).
 */
const harness = withTestDatabase();

const TZ = "America/Los_Angeles";
const CUTOFF = "23:59";
const DISH_BILL = 22000;
const DISH_NET = 20000;

let T: Tenant;
let item: ItemView;
/** The first real bill and its cash payment, refunded in later steps. */
let billAId: string;
let paymentAId: string;

const businessDayNow = () => businessDateAt(new Date(), TZ, CUTOFF);

async function newTable(label: string, test = false): Promise<TableContext> {
  const table = await createTable(T.ownerCtx, T.branchId, { label, seats: 4 });
  await getTableQr(T.ownerCtx, table.id);
  return { organizationId: T.orgId, branchId: T.branchId, tableId: table.id, test };
}

/** A guest orders one dish and staff confirm it. Returns the session of the table. */
async function orderOneDish(table: TableContext): Promise<string> {
  const placed = await placeOrder(table, null, `guest-${randomUUID()}`, {
    cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Report Guest", phone: "9876543210" },
  });
  if (placed.order.status === "pending_confirmation") await confirmOrder(T.ownerCtx, placed.order.id);
  const [session] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
    tx
      .select({ id: tableSessions.id })
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, table.tableId), eq(tableSessions.status, "open"))),
  );
  if (!session) throw new Error("The table has no open session");
  return session.id;
}

async function billOf(sessionId: string) {
  return getOrCreateBillForSession(T.ownerCtx, sessionId);
}

async function payCash(billId: string, amountPaise: number, businessDate?: string) {
  return recordPayment(T.ownerCtx, billId, {
    method: "cash",
    amountPaise,
    idempotencyKey: `pay-${randomUUID()}`,
    businessDate,
  });
}

async function readBill(billId: string) {
  const [row] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
    tx.select().from(bills).where(eq(bills.id, billId)),
  );
  return row!;
}

describe("reports and daily close follow the outlet's business day", () => {
  let tableA: TableContext;
  let day: string;

  it("sets up an outlet whose business day is not the UTC day", async () => {
    harness.db();
    T = await makeTenant("bizday");
    // In force from the past: this outlet's business day is always an earlier date than the day the rate was added.
    await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5, validFrom: "2020-01-01" });
    await saveTaxDetails(T.ownerCtx, {
      gstRegistered: true,
      legalName: "Kaleva Hospitality Pvt Ltd",
      gstin: "27AAPFU0939F1ZV",
    });
    await saveServiceCharge(T.ownerCtx, T.branchId, { enabled: true, ratePercent: 5, taxable: false });
    await withScope({ orgId: T.orgId, userId: T.owner.id, branchIds: "*" }, (tx) =>
      tx.update(branches).set({ timezone: TZ, businessDayCutoff: CUTOFF }).where(eq(branches.id, T.branchId)),
    );
    const cat = await createCategory(T.ownerCtx, { name: "Business day" });
    item = await createItem(T.ownerCtx, {
      categoryId: cat.id,
      name: "Crispy Corn",
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      variants: [{ name: "Standard", pricePaise: 20000 }],
    });
    await setCategoryStatus(T.ownerCtx, cat.id, "published");
    await setItemStatus(T.ownerCtx, item.id, "published");
  });

  it("#47 puts a paid bill, its payment and its sale on the business day, not the UTC day", async () => {
    tableA = await newTable("A-01");
    const sessionId = await orderOneDish(tableA);
    const bill = await billOf(sessionId);
    billAId = bill.id;
    expect(bill.totalPaise).toBe(DISH_BILL);
    const pay = await payCash(billAId, DISH_BILL);
    paymentAId = pay.paymentId;
    day = businessDayNow();

    const overview = await getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(overview.totalBillsCount).toBe(1);
    expect(overview.totalBilledPaise).toBe(DISH_BILL);
    expect(overview.netSalesPaise).toBe(DISH_NET);
    expect(overview.collectedPaise).toBe(DISH_BILL);
    expect(overview.dailyTrend.map((d) => d.date)).toEqual([day]);

    // The UTC calendar day is a different date for this outlet, and holds nothing.
    const utcDay = new Date().toISOString().slice(0, 10);
    if (utcDay !== day) {
      const wrongDay = await getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: utcDay, to: utcDay });
      expect(wrongDay.totalBillsCount).toBe(0);
      expect(wrongDay.collectedPaise).toBe(0);
    }

    const methods = await getPaymentMethodsReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(methods.totalCollectedPaise).toBe(DISH_BILL);
    const items = await getItemPerformanceReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(items.items.find((i) => i.itemName === "Crispy Corn")?.quantitySold).toBe(1);

    const close = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(close.totalBillsCount).toBe(1);
    expect(close.netSalesPaise).toBe(DISH_NET);
    expect(close.expectedCashPaise).toBe(DISH_BILL);
  });

  it("#47 counts a bill that is still open as money to collect, not as a sale", async () => {
    const tableB = await newTable("B-01");
    const sessionB = await orderOneDish(tableB);
    await billOf(sessionB);

    const overview = await getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(overview.totalBillsCount).toBe(1);
    expect(overview.totalBilledPaise).toBe(DISH_BILL);
    expect(overview.openBillsCount).toBe(1);
    expect(overview.outstandingPaise).toBe(DISH_BILL);

    const close = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(close.totalBillsCount).toBe(1);
    expect(close.openSessionsCount).toBe(1);
    expect(close.unsettledPaise).toBe(DISH_BILL);
  });

  it("#47 takes a cash refund paid out the next day off that day's cash, not the day of the payment", async () => {
    const nextDay = addDays(day, 1);
    await issueRefund(T.ownerCtx, billAId, {
      paymentId: paymentAId,
      amountPaise: 5000,
      reason: "Dish sent back",
      businessDate: nextDay,
    });

    const dayOne = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(dayOne.expectedCashPaise).toBe(DISH_BILL);
    const dayTwo = await getDailyCloseStatus(T.ownerCtx, T.branchId, nextDay);
    expect(dayTwo.expectedCashPaise).toBe(-5000);
    expect(dayTwo.byMethod["cash"]?.amountPaise).toBe(-5000);

    const refundDay = await getPaymentMethodsReport(T.ownerCtx, { branchId: T.branchId, from: nextDay, to: nextDay });
    expect(refundDay.totalRefundedPaise).toBe(5000);
    const payDay = await getPaymentMethodsReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(payDay.totalRefundedPaise).toBe(0);
  });

  it("rejects a report range that is not real dates", async () => {
    await expect(
      getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: "yesterday", to: day }),
    ).rejects.toThrow(/valid date|year-month-day/i);
    await expect(
      getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: "2026-02-30", to: day }),
    ).rejects.toThrow();
    await expect(
      getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: day, to: addDays(day, -3) }),
    ).rejects.toThrow(/after the end date/i);
    await expect(getDiscountsAndVoidsReport(T.ownerCtx, { branchId: T.branchId, from: "x" })).rejects.toThrow();
  });
});

describe("#49 practice orders are not sales and take no real invoice number", () => {
  it("leaves a paid practice order out of every report and out of the invoice series", async () => {
    harness.db();
    const day = businessDayNow();
    const before = await getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });

    // A real bill takes the next invoice number.
    const realOne = await orderOneDish(await newTable("R-01"));
    const billOne = await billOf(realOne);
    const paidOne = await payCash(billOne.id, DISH_BILL);
    const numberOne = Number(paidOne.invoiceNumber!.split("/").pop());

    // A practice order is placed, confirmed, billed and paid like a real one.
    const practiceTable = await newTable("P-01", true);
    const practiceSession = await orderOneDish(practiceTable);
    const practiceBill = await billOf(practiceSession);
    const practicePaid = await payCash(practiceBill.id, DISH_BILL);
    expect(practicePaid.billStatus).toBe("paid");
    expect(practicePaid.invoiceNumber).toBeNull();

    const row = await readBill(practiceBill.id);
    expect(row.isTest).toBe(true);
    expect(row.invoiceNumber).toBeNull();
    const [practicePayment] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
      tx.select().from(payments).where(eq(payments.id, practicePaid.paymentId)),
    );
    expect(practicePayment!.isTest).toBe(true);

    // The next real bill carries on from the real one, with no hole.
    const realTwo = await orderOneDish(await newTable("R-02"));
    const billTwo = await billOf(realTwo);
    const paidTwo = await payCash(billTwo.id, DISH_BILL);
    expect(Number(paidTwo.invoiceNumber!.split("/").pop())).toBe(numberOne + 1);

    // Only the two real bills moved the figures.
    const after = await getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(after.totalBillsCount - before.totalBillsCount).toBe(2);
    expect(after.collectedPaise - before.collectedPaise).toBe(2 * DISH_BILL);
    expect(after.totalBilledPaise - before.totalBilledPaise).toBe(2 * DISH_BILL);
    const methods = await getPaymentMethodsReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
    expect(methods.totalCollectedPaise).toBe(after.collectedPaise);
    const close = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(close.totalBillsCount).toBe(after.totalBillsCount);
    // The 5,000 paise cash refund was paid out on the next day, so it does not touch this day's cash.
    expect(close.expectedCashPaise).toBe(after.collectedPaise);

    // An unpaid practice order left on its table does not hold up closing the day (checked in the next describe).
    await orderOneDish(await newTable("P-02", true));
  });
});

describe("#48 a closed business day is locked", () => {
  let day: string;
  let nextDay: string;

  it("cannot be closed while a table still has an order nobody has paid for", async () => {
    harness.db();
    day = businessDayNow();
    nextDay = addDays(day, 1);
    // B-01 from the first describe still has a confirmed, unpaid order.
    await expect(
      closeDay(T.ownerCtx, { branchId: T.branchId, businessDate: day, countedCashPaise: 0 }),
    ).rejects.toThrow(/still open on a table/i);
  });

  it("rejects a malformed date, a date that does not exist and a date that has not started", async () => {
    for (const bad of ["", "17/04/2026", "2026-13-01", "2026-02-30", "not a date"]) {
      await expect(
        closeDay(T.ownerCtx, { branchId: T.branchId, businessDate: bad, countedCashPaise: 0 }),
      ).rejects.toThrow();
    }
    await expect(
      closeDay(T.ownerCtx, { branchId: T.branchId, businessDate: addDays(day, 5), countedCashPaise: 0 }),
    ).rejects.toThrow(/not started/i);
    await expect(
      closeDay(T.ownerCtx, { branchId: T.branchId, businessDate: day, countedCashPaise: -1 }),
    ).rejects.toThrow();
    await expect(
      closeDay(T.ownerCtx, { branchId: T.branchId, businessDate: day, countedCashPaise: 10.5 }),
    ).rejects.toThrow();
    await expect(getDailyCloseStatus(T.ownerCtx, T.branchId, "2026-02-30")).rejects.toThrow();
  });

  it("closes once every real table is settled, even with a practice order still open", async () => {
    const [sessionB] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
      tx
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(and(eq(tableSessions.status, "open"), eq(tableSessions.isTest, false))),
    );
    const billB = await billOf(sessionB!.id);
    await payCash(billB.id, billB.totalPaise);

    const preview = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    const closed = await closeDay(T.ownerCtx, {
      branchId: T.branchId,
      businessDate: day,
      countedCashPaise: preview.expectedCashPaise,
      notes: "All tables settled",
    });
    expect(closed.variancePaise).toBe(0);
    const status = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(status.isClosed).toBe(true);
  });

  it("refuses a payment or a refund on the closed day, and takes them again after an Administrator reopens it", async () => {
    const tableC = await newTable("C-01");
    const sessionC = await orderOneDish(tableC);
    const billC = await billOf(sessionC);

    await expect(payCash(billC.id, billC.totalPaise)).rejects.toThrow(/is closed/i);
    await expect(
      issueRefund(T.ownerCtx, billAId, {
        paymentId: paymentAId,
        amountPaise: 1000,
        reason: "Late complaint",
      }),
    ).rejects.toThrow(/is closed/i);

    // Nothing was written.
    const rows = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
      tx.select().from(payments).where(eq(payments.billId, billC.id)),
    );
    expect(rows).toHaveLength(0);

    // A payment the gateway has already taken cannot be refused: it goes onto the next open day.
    const online = await withScope({ orgId: T.orgId, userId: T.owner.id, branchIds: "*" }, (tx) =>
      recordPaymentTx(tx, { type: "system" }, billC.id, {
        method: "online",
        amountPaise: billC.totalPaise,
        reference: "pay_gateway_1",
        idempotencyKey: `online-${randomUUID()}`,
      }),
    );
    expect(online.billStatus).toBe("paid");
    const [moved] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
      tx.select().from(payments).where(eq(payments.id, online.paymentId)),
    );
    expect(moved!.businessDate).toBe(nextDay);

    // The closed day's snapshot did not change.
    const status = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(status.isClosed).toBe(true);

    // After a reopen, the same refund goes through on that day.
    await reopenDay(T.ownerCtx, { branchId: T.branchId, businessDate: day, reason: "Late refund approved" });
    await issueRefund(T.ownerCtx, billAId, {
      paymentId: paymentAId,
      amountPaise: 1000,
      reason: "Late complaint",
    });
    const reopened = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
    expect(reopened.status).toBe("reopened");
    expect(reopened.expectedCashPaise).toBeLessThan(status.expectedCashPaise);
  });
});
