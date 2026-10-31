import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  confirmOrder,
  getTableBoard,
  manualCloseTableSession,
  participantTokenFor,
  placeOrder,
  unlockTableOrdering,
  type TableContext,
} from "@/modules/orders";
import { saveTaxMode } from "@/modules/outlets";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import {
  bills,
  getBill,
  getBillBySession,
  getOrCreateBillForSession,
  getReceiptViewData,
  previewSessionBill,
  recordPayment,
  taxDisplayLines,
} from "@/modules/billing";
import { eq } from "drizzle-orm";
import { branches } from "@/modules/tenancy/schema";
import { withScope } from "@/lib/db/scope";
import { orders, tableSessions } from "@/modules/orders/schema";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Money fixes in billing (issues #31, #32, #33, #34). Each describe builds its own restaurant, so a settings change in one cannot
 * leak into another. Every dish costs 200 rupees with 5% GST and the outlet charges 5% service, prices before tax.
 */
const harness = withTestDatabase();

type Restaurant = {
  T: Tenant;
  item: ItemView;
  table: (label: string) => Promise<TableContext>;
};

async function restaurant(label: string): Promise<Restaurant> {
  harness.db();
  const T = await makeTenant(label);
  await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await saveTaxDetails(T.ownerCtx, {
    gstRegistered: true,
    legalName: "Kaleva Hospitality Pvt Ltd",
    gstin: "27AAPFU0939F1ZV",
  });
  await saveServiceCharge(T.ownerCtx, T.branchId, {
    enabled: true,
    ratePercent: 5,
    taxable: false,
  });
  const cat = await createCategory(T.ownerCtx, { name: "Money fixes" });
  const item = await createItem(T.ownerCtx, {
    categoryId: cat.id,
    name: "Crispy Corn",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 20000 }],
  });
  await setCategoryStatus(T.ownerCtx, cat.id, "published");
  await setItemStatus(T.ownerCtx, item.id, "published");
  return {
    T,
    item,
    table: async (tableLabel) => {
      const table = await createTable(T.ownerCtx, T.branchId, { label: tableLabel, seats: 4 });
      await getTableQr(T.ownerCtx, table.id);
      return { organizationId: T.orgId, branchId: T.branchId, tableId: table.id, test: false };
    },
  };
}

/** A guest orders `quantity` dishes. Pass the key of an earlier order to order again as the same guest. */
async function order(
  R: Restaurant,
  table: TableContext,
  options: { quantity?: number; sameGuestAs?: string } = {},
) {
  const key = `guest-${randomUUID()}`;
  const placed = await placeOrder(
    table,
    options.sameGuestAs ? participantTokenFor(options.sameGuestAs, table.tableId) : null,
    key,
    {
      cart: {
        lines: [
          { itemId: R.item.id, variantId: R.item.variants[0]!.id, quantity: options.quantity ?? 1 },
        ],
      },
      customer: { name: "Money Guest", phone: "9876543210" },
    },
  );
  if (placed.order.status === "pending_confirmation") {
    await confirmOrder(R.T.ownerCtx, placed.order.id);
  }
  return { key, order: placed.order };
}

async function sessionOf(R: Restaurant, table: TableContext): Promise<string> {
  const board = await getTableBoard(R.T.ownerCtx, R.T.branchId);
  const sessionId = board.find((t) => t.tableId === table.tableId)?.sessionId;
  if (!sessionId) throw new Error("The table has no open session");
  return sessionId;
}

describe("#33 a bill uses the terms its orders were placed under", () => {
  it("ignores a tax-mode or service-charge change made while the table is open, and gives the next table the new terms", async () => {
    const R = await restaurant("terms");
    const tableOne = await R.table("T-01");

    // 200 + 5% service + 5% tax on the dish = 220 rupees, prices before tax.
    const first = await order(R, tableOne);
    expect(first.order.totalPaise).toBe(22000);

    // The owner switches to prices-include-tax and a 12% service charge while the table is still eating.
    await saveTaxMode(R.T.ownerCtx, R.T.branchId, true);
    await saveServiceCharge(R.T.ownerCtx, R.T.branchId, {
      enabled: true,
      ratePercent: 12,
      taxable: false,
    });

    // The bill still agrees with the 220 rupees the guest was shown.
    const sessionId = await sessionOf(R, tableOne);
    const bill = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(bill.pricingMode).toBe("tax_exclusive");
    expect(bill.serviceChargePaise).toBe(1000);
    expect(bill.totalPaise).toBe(22000);

    // A second order at the same table is priced under the same terms, so the bill is the sum of what was shown.
    const second = await order(R, tableOne, { sameGuestAs: first.key });
    expect(second.order.totalPaise).toBe(22000);
    const bothOrders = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(bothOrders.pricingMode).toBe("tax_exclusive");
    expect(bothOrders.totalPaise).toBe(44000);

    // The next table starts under the new terms: tax inside the 200, plus 12% service = 224 rupees.
    const tableTwo = await R.table("T-02");
    const fresh = await order(R, tableTwo);
    expect(fresh.order.totalPaise).toBe(22400);
    const freshBill = await getOrCreateBillForSession(R.T.ownerCtx, await sessionOf(R, tableTwo));
    expect(freshBill.pricingMode).toBe("tax_inclusive");
    expect(freshBill.totalPaise).toBe(22400);
  });
});

/** The status of every order id given, read straight from the table. */
async function statusesOf(R: Restaurant, orderIds: string[]): Promise<string[]> {
  const rows = await withScope({ orgId: R.T.orgId, branchIds: [R.T.branchId] }, (tx) =>
    tx.select({ id: orders.id, status: orders.status }).from(orders),
  );
  return orderIds.map((id) => rows.find((r) => r.id === id)?.status ?? "missing");
}

describe("#32 a payment is worked out from the orders at the table now", () => {
  it("bills an order placed while the cashier had the bill open, and stops new orders once payment starts", async () => {
    const R = await restaurant("pay-now");
    const table = await R.table("T-01");
    const first = await order(R, table);
    const sessionId = await sessionOf(R, table);

    // The cashier opens the bill: 220 rupees due.
    const bill = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(bill.duePaise).toBe(22000);

    // A guest orders again while that bill is on the screen.
    const second = await order(R, table, { sameGuestAs: first.key });

    // The cashier takes the 220 rupees they saw. The payment is worked out again, so the new order is on the bill and 220
    // rupees is still owed. The table is not closed and the second order is not settled for free.
    const part = await recordPayment(R.T.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 22000,
      idempotencyKey: `pay-${randomUUID()}`,
    });
    expect(part.billStatus).toBe("partially_paid");
    expect(part.duePaise).toBe(22000);
    expect(part.sessionClosed).toBe(false);
    expect(await statusesOf(R, [first.order.id, second.order.id])).toEqual([
      "confirmed",
      "confirmed",
    ]);

    // Payment has started, so phones no longer add to the table.
    const board = await getTableBoard(R.T.ownerCtx, R.T.branchId);
    expect(board.find((t) => t.tableId === table.tableId)?.status).toBe("bill_requested");
    await expect(order(R, table, { sameGuestAs: first.key })).rejects.toThrow(
      /bill has been requested/i,
    );

    // Paying the rest closes the table and settles both orders.
    const rest = await recordPayment(R.T.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 22000,
      idempotencyKey: `pay-${randomUUID()}`,
    });
    expect(rest.billStatus).toBe("paid");
    expect(rest.sessionClosed).toBe(true);
    expect(await statusesOf(R, [first.order.id, second.order.id])).toEqual(["settled", "settled"]);
  });
});

describe("#31 an order placed after a part-payment is billed, never settled for free", () => {
  /** A table that has ordered 220 rupees and paid 100 of it, so its bill is frozen, then ordered another 220 after staff unlocked it. */
  async function partPaidTableWithLateOrder(label: string) {
    const R = await restaurant(label);
    const table = await R.table("T-01");
    const first = await order(R, table);
    const sessionId = await sessionOf(R, table);
    const bill = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    await recordPayment(R.T.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 10000,
      idempotencyKey: `pay-${randomUUID()}`,
    });
    // Payment has started, so the table is locked. Staff open it again and the guests order more.
    await unlockTableOrdering(R.T.ownerCtx, sessionId);
    const late = await order(R, table, { sameGuestAs: first.key });
    return { R, table, first, late, sessionId, billId: bill.id };
  }

  it("shows the late order on the bill the cashier opens, with the earlier payment kept", async () => {
    const { R, first, late, sessionId } = await partPaidTableWithLateOrder("late-view");

    const bill = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(bill.lines).toHaveLength(2);
    expect(bill.totalPaise).toBe(44000);
    expect(bill.paidPaise).toBe(10000);
    expect(bill.duePaise).toBe(34000);

    const rest = await recordPayment(R.T.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 34000,
      idempotencyKey: `pay-${randomUUID()}`,
    });
    expect(rest.billStatus).toBe("paid");
    expect(rest.sessionClosed).toBe(true);
    expect(await statusesOf(R, [first.order.id, late.order.id])).toEqual(["settled", "settled"]);
  });

  it("adds the late order when the cashier pays without reopening the bill, and does not close the table on the old total", async () => {
    const { R, first, late, billId } = await partPaidTableWithLateOrder("late-pay");

    // The cashier still has the old figure in mind: 120 rupees left. The bill is worked out again inside the payment, so 340
    // is owed and 120 does not close the table. The late order stays unsettled.
    const part = await recordPayment(R.T.ownerCtx, billId, {
      method: "cash",
      amountPaise: 12000,
      idempotencyKey: `pay-${randomUUID()}`,
    });
    expect(part.billStatus).toBe("partially_paid");
    expect(part.sessionClosed).toBe(false);
    expect(part.duePaise).toBe(22000);
    expect(await statusesOf(R, [first.order.id, late.order.id])).toEqual([
      "confirmed",
      "confirmed",
    ]);

    const rest = await recordPayment(R.T.ownerCtx, billId, {
      method: "cash",
      amountPaise: 22000,
      idempotencyKey: `pay-${randomUUID()}`,
    });
    expect(rest.billStatus).toBe("paid");
    expect(rest.sessionClosed).toBe(true);
    expect(await statusesOf(R, [first.order.id, late.order.id])).toEqual(["settled", "settled"]);
  });
});

describe("#34 a receipt carries the restaurant's registration details and the tax split", () => {
  it("shows the legal name, GSTIN and outlet address, and splits GST into CGST and SGST", async () => {
    const R = await restaurant("receipt");
    await withScope({ orgId: R.T.orgId, userId: R.T.owner.id, branchIds: "*" }, (tx) =>
      tx
        .update(branches)
        .set({
          addressLine1: "12 MG Road",
          city: "Pune",
          state: "Maharashtra",
          postalCode: "411001",
        })
        .where(eq(branches.id, R.T.branchId)),
    );
    const table = await R.table("T-01");
    await order(R, table);
    const bill = await getOrCreateBillForSession(R.T.ownerCtx, await sessionOf(R, table));
    await recordPayment(R.T.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: bill.duePaise,
      idempotencyKey: `pay-${randomUUID()}`,
    });

    const receipt = await getReceiptViewData(bill.id, R.T.orgId);
    expect(receipt.legalName).toBe("Kaleva Hospitality Pvt Ltd");
    expect(receipt.gstin).toBe("27AAPFU0939F1ZV");
    expect(receipt.branchAddress).toBe("12 MG Road, Pune, Maharashtra 411001");

    // 5% GST on a 200 rupee dish is 10 rupees, shown as 5 CGST and 5 SGST. The bill's total tax is not changed.
    const tax = taxDisplayLines(receipt.taxBreakup);
    expect(tax).toEqual([
      { label: "CGST 2.5%", taxPaise: 500 },
      { label: "SGST 2.5%", taxPaise: 500 },
    ]);
    expect(tax.reduce((sum, t) => sum + t.taxPaise, 0)).toBe(receipt.taxTotalPaise);
  });
});

describe("#12 looking at a table writes nothing", () => {
  const billsOf = (R: Restaurant, sessionId: string) =>
    withScope({ orgId: R.T.orgId, branchIds: "*" }, (tx) =>
      tx.select().from(bills).where(eq(bills.tableSessionId, sessionId)),
    );

  it("previews the bill from the open orders without creating one, and opens it only on request", async () => {
    const R = await restaurant("preview");
    const table = await R.table("T-01");
    await order(R, table);
    const sessionId = await sessionOf(R, table);

    // 200 + 5% service + 5% tax on the dish = 220 rupees.
    const screen = await previewSessionBill(R.T.ownerCtx, sessionId);
    expect(screen.bill).toBeNull();
    expect(screen.preview).toMatchObject({ totalPaise: 22000, itemCount: 1, canOpen: true });
    expect(await getBillBySession(R.T.ownerCtx, sessionId)).toBeNull();
    expect(await billsOf(R, sessionId)).toHaveLength(0);

    const opened = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(opened.totalPaise).toBe(22000);
    expect(await billsOf(R, sessionId)).toHaveLength(1);

    const again = await previewSessionBill(R.T.ownerCtx, sessionId);
    expect(again.preview).toBeNull();
    expect(again.bill?.id).toBe(opened.id);
    expect(again.stale).toBe(false);
    // Opening twice still gives one bill.
    await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(await billsOf(R, sessionId)).toHaveLength(1);
  });

  it("flags a bill that has fallen behind its orders, without changing it", async () => {
    const R = await restaurant("stale");
    const table = await R.table("T-01");
    const first = await order(R, table);
    const sessionId = await sessionOf(R, table);
    const opened = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);

    await order(R, table, { sameGuestAs: first.key });
    const behind = await previewSessionBill(R.T.ownerCtx, sessionId);
    expect(behind.stale).toBe(true);
    expect(behind.bill?.totalPaise).toBe(opened.totalPaise); // viewing did not recalculate it
    expect((await getBill(R.T.ownerCtx, opened.id)).totalPaise).toBe(22000);

    const updated = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(updated.totalPaise).toBe(44000);
    expect((await previewSessionBill(R.T.ownerCtx, sessionId)).stale).toBe(false);
  });
});

describe("#60 a closed table cannot be billed, and a payment key belongs to one bill", () => {
  const sessionRow = (R: Restaurant, sessionId: string) =>
    withScope({ orgId: R.T.orgId, branchIds: "*" }, async (tx) => {
      const [row] = await tx.select().from(tableSessions).where(eq(tableSessions.id, sessionId));
      return row!;
    });

  it("refuses to open a bill for a table staff already closed", async () => {
    const R = await restaurant("closed-open");
    const table = await R.table("T-01");
    await order(R, table);
    const sessionId = await sessionOf(R, table);
    await manualCloseTableSession(R.T.ownerCtx, sessionId, "Guest walked out");

    await expect(getOrCreateBillForSession(R.T.ownerCtx, sessionId)).rejects.toMatchObject({
      code: "rule_violation",
    });
    expect((await previewSessionBill(R.T.ownerCtx, sessionId)).preview?.canOpen).toBe(false);
    expect(await getBillBySession(R.T.ownerCtx, sessionId)).toBeNull();
  });

  it("refuses a payment once the table is closed, and keeps the real close reason", async () => {
    const R = await restaurant("closed-pay");
    const table = await R.table("T-01");
    await order(R, table);
    const sessionId = await sessionOf(R, table);
    const bill = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    await manualCloseTableSession(R.T.ownerCtx, sessionId, "Guest walked out");

    await expect(
      recordPayment(R.T.ownerCtx, bill.id, {
        method: "cash",
        amountPaise: bill.duePaise,
        idempotencyKey: `pay-${randomUUID()}`,
      }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    const session = await sessionRow(R, sessionId);
    expect(session.closeReason).toBe("staff_closed");
    expect((await getBill(R.T.ownerCtx, bill.id)).payments).toHaveLength(0);
  });

  it("will not take the same payment key on a second bill, and still repeats the first bill's payment", async () => {
    const R = await restaurant("key-reuse");
    const tableA = await R.table("T-01");
    const tableB = await R.table("T-02");
    await order(R, tableA);
    await order(R, tableB);
    const billA = await getOrCreateBillForSession(R.T.ownerCtx, await sessionOf(R, tableA));
    const billB = await getOrCreateBillForSession(R.T.ownerCtx, await sessionOf(R, tableB));

    const key = `pay-${randomUUID()}`;
    const first = await recordPayment(R.T.ownerCtx, billA.id, {
      method: "cash",
      amountPaise: 5000,
      idempotencyKey: key,
    });
    const repeat = await recordPayment(R.T.ownerCtx, billA.id, {
      method: "cash",
      amountPaise: 5000,
      idempotencyKey: key,
    });
    expect(repeat.paymentId).toBe(first.paymentId);

    await expect(
      recordPayment(R.T.ownerCtx, billB.id, {
        method: "cash",
        amountPaise: 5000,
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    const after = await getBill(R.T.ownerCtx, billB.id);
    expect(after.payments).toHaveLength(0);
    expect(after.paidPaise).toBe(0);
  });
});
