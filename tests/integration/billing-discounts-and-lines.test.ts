import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { assignPermissionSet } from "@/modules/access";
import {
  applyDiscount,
  compBillLine,
  getBill,
  getOrCreateBillForSession,
  voidBill,
  voidBillLine,
} from "@/modules/billing";
import { billAdjustments, billLines } from "@/modules/billing/schema";
import { applyCouponToBill, createCoupon, listCoupons, releaseCouponForVoidedBill } from "@/modules/crm";
import { couponRedemptions } from "@/modules/crm/schema";
import { createCategory, createItem, setCategoryStatus, setItemStatus, type ItemView } from "@/modules/menu";
import { confirmOrder, getTableBoard, participantTokenFor, placeOrder, type TableContext } from "@/modules/orders";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { enableCrm, makeTenant, makeUser, PASSWORD, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Discounts and bill lines (issues #46, #52, #59). Every dish costs 200 rupees with 5% GST and the outlet charges 5% service.
 * A cashier may give up to 10% on their own, a branch manager up to 20%, the owner anything.
 */
const harness = withTestDatabase();

type Restaurant = { T: Tenant; item: ItemView; table: (label: string) => Promise<TableContext> };

async function restaurant(label: string): Promise<Restaurant> {
  harness.db();
  const T = await makeTenant(label);
  await enableCrm(T.orgId);
  await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await saveTaxDetails(T.ownerCtx, { gstRegistered: true, legalName: "Kaleva Hospitality Pvt Ltd", gstin: "27AAPFU0939F1ZV" });
  await saveServiceCharge(T.ownerCtx, T.branchId, { enabled: true, ratePercent: 5, taxable: false });
  const cat = await createCategory(T.ownerCtx, { name: "Discounts" });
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

async function order(R: Restaurant, table: TableContext, sameGuestAs?: string) {
  const key = sameGuestAs ?? `guest-${randomUUID()}`;
  const placed = await placeOrder(table, sameGuestAs ? participantTokenFor(sameGuestAs, table.tableId) : null, key, {
    cart: { lines: [{ itemId: R.item.id, variantId: R.item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Discount Guest", phone: "9876543210" },
  });
  if (placed.order.status === "pending_confirmation") await confirmOrder(R.T.ownerCtx, placed.order.id);
  return key;
}

/** A table with `dishes` dishes on it and its open bill. */
async function openBill(R: Restaurant, label: string, dishes = 1) {
  const table = await R.table(label);
  const key = await order(R, table);
  for (let i = 1; i < dishes; i++) await order(R, table, key);
  const board = await getTableBoard(R.T.ownerCtx, R.T.branchId);
  const sessionId = board.find((t) => t.tableId === table.tableId)!.sessionId!;
  return { bill: await getOrCreateBillForSession(R.T.ownerCtx, sessionId), sessionId };
}

/** Someone with the given access level on the first outlet. */
async function staffWith(R: Restaurant, label: string, setKey: string) {
  const user = await makeUser(`${R.T.label}-${label}`);
  await withScope({ orgId: R.T.orgId, userId: R.T.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: user.id, organizationId: R.T.orgId, kind: "staff" }),
  );
  await assignPermissionSet(R.T.ownerCtx, user.id, {
    permissionSetId: R.T.sets[setKey] as string,
    allBranches: false,
    branchIds: [R.T.branchId],
  });
  return user;
}

async function discountRows(billId: string) {
  return harness.db().owner.db.select().from(billAdjustments).where(eq(billAdjustments.billId, billId)).orderBy(desc(billAdjustments.createdAt));
}

describe("#46 a discount's approval is checked and its amount is bounded", () => {
  it("refuses an approver who is made up, has the wrong password, is the cashier, works elsewhere or has too low a limit", async () => {
    const R = await restaurant("approval");
    const { bill } = await openBill(R, "A-01");
    const cashierCtx = await R.T.cashierCtx();
    const forty = { type: "percent", percentBp: 4000, reason: "Regular guest" } as const;

    // Above the cashier's 10% with nobody to approve it.
    await expect(applyDiscount(cashierCtx, bill.id, forty)).rejects.toMatchObject({ code: "rule_violation" });

    // An approver that does not exist.
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: "nobody@example.test", password: PASSWORD } }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    // Typed free text, the way the old screen sent it.
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: "any text at all", password: "x" } }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    // A real manager, wrong password.
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: R.T.owner.email, password: "not the password" } }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    // The cashier approving themselves, even with their own right password.
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: R.T.cashier.email, password: PASSWORD } }),
    ).rejects.toThrow(/own discount/);
    // Another cashier, whose own limit is 10%.
    const otherCashier = await staffWith(R, "cashier2", "cashier");
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: otherCashier.email, password: PASSWORD } }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    // A branch manager, whose limit is 20%, asked to approve 40%.
    const manager = await staffWith(R, "manager", "branch_manager");
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: manager.email, password: PASSWORD } }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    // The owner of another restaurant has a real account and password but does not work here.
    const stranger = await restaurant("approval-other");
    await expect(
      applyDiscount(cashierCtx, bill.id, { ...forty, approver: { email: stranger.T.owner.email, password: PASSWORD } }),
    ).rejects.toMatchObject({ code: "rule_violation" });

    // None of it touched the bill.
    expect((await getBill(R.T.ownerCtx, bill.id)).discountPaise).toBe(0);
    expect(await discountRows(bill.id)).toHaveLength(0);
  });

  it("accepts a real approver whose limit covers the discount, and records who approved", async () => {
    const R = await restaurant("approval-ok");
    const { bill } = await openBill(R, "A-01");
    const cashierCtx = await R.T.cashierCtx();
    const manager = await staffWith(R, "manager", "branch_manager");

    // 15% is above the cashier's 10% and inside the manager's 20%.
    await applyDiscount(cashierCtx, bill.id, {
      type: "percent",
      percentBp: 1500,
      reason: "Regular guest",
      approver: { email: manager.email, password: PASSWORD },
    });
    expect((await getBill(R.T.ownerCtx, bill.id)).discountPaise).toBe(3000);
    const [row] = await discountRows(bill.id);
    expect(row).toMatchObject({ approvedById: manager.id, appliedById: R.T.cashier.id });

    // The owner can approve any amount.
    const second = await openBill(R, "A-02");
    await applyDiscount(cashierCtx, second.bill.id, {
      type: "percent",
      percentBp: 4000,
      reason: "Owner's friend",
      approver: { email: R.T.owner.email, password: PASSWORD },
    });
    expect((await getBill(R.T.ownerCtx, second.bill.id)).discountPaise).toBe(8000);
    expect((await discountRows(second.bill.id))[0]?.approvedById).toBe(R.T.owner.id);
  });

  it("refuses a negative, zero, over-100% or fractional percent, and an amount that is not between 1 paise and the subtotal", async () => {
    const R = await restaurant("bounds");
    const { bill } = await openBill(R, "B-01"); // subtotal 20000
    for (const percentBp of [-5000, 0, 10001, 1.5, Number.NaN]) {
      await expect(applyDiscount(R.T.ownerCtx, bill.id, { type: "percent", percentBp, reason: "bad" })).rejects.toMatchObject({
        code: "validation_failed",
      });
    }
    for (const amountPaise of [-100, 0, 20001, 10.5]) {
      await expect(applyDiscount(R.T.ownerCtx, bill.id, { type: "amount", amountPaise, reason: "bad" })).rejects.toMatchObject({
        code: "validation_failed",
      });
    }
    expect((await getBill(R.T.ownerCtx, bill.id)).totalPaise).toBe(bill.totalPaise);

    // The edges are allowed.
    await applyDiscount(R.T.ownerCtx, bill.id, { type: "percent", percentBp: 10000, reason: "Owner's table" });
    expect((await getBill(R.T.ownerCtx, bill.id)).discountPaise).toBe(20000);
    await applyDiscount(R.T.ownerCtx, bill.id, { type: "amount", amountPaise: 20000, reason: "Owner's table" });
    expect((await getBill(R.T.ownerCtx, bill.id)).discountPaise).toBe(20000);
  });
});

describe("#52 a coupon and a manual discount do not overwrite each other", () => {
  async function coupon(R: Restaurant, code: string) {
    await createCoupon(R.T.ownerCtx, { code, type: "percent", value: 1000, maxUses: 5 });
    return async () => (await listCoupons(R.T.ownerCtx)).find((c) => c.code === code)!.usedCount;
  }
  async function redemptions(billId: string) {
    return harness.db().owner.db.select().from(couponRedemptions).where(eq(couponRedemptions.billId, billId));
  }

  it("refuses a manual discount on a bill that has a coupon", async () => {
    const R = await restaurant("coupon-then-manual");
    const used = await coupon(R, "TENOFF");
    const { bill } = await openBill(R, "C-01");
    expect((await applyCouponToBill(R.T.ownerCtx, bill.id, "TENOFF")).discountPaise).toBe(2000);

    await expect(
      applyDiscount(R.T.ownerCtx, bill.id, { type: "percent", percentBp: 500, reason: "Regular guest" }),
    ).rejects.toThrow(/already has a coupon/);

    // Bill total, redemption amount and coupon count all agree.
    const after = await getBill(R.T.ownerCtx, bill.id);
    expect(after.discountPaise).toBe(2000);
    expect((await redemptions(bill.id)).map((r) => r.discountPaise)).toEqual([2000]);
    expect(await used()).toBe(1);
  });

  it("refuses a coupon on a bill that has a manual discount, and does not use the coupon up", async () => {
    const R = await restaurant("manual-then-coupon");
    const used = await coupon(R, "TENOFF");
    const { bill } = await openBill(R, "C-01");
    await applyDiscount(R.T.ownerCtx, bill.id, { type: "percent", percentBp: 500, reason: "Regular guest" });

    await expect(applyCouponToBill(R.T.ownerCtx, bill.id, "TENOFF")).rejects.toThrow(/already has a discount/);

    expect((await getBill(R.T.ownerCtx, bill.id)).discountPaise).toBe(1000);
    expect(await redemptions(bill.id)).toHaveLength(0);
    expect(await used()).toBe(0);
  });

  it("records the discount the bill actually took when a dish was comped", async () => {
    const R = await restaurant("coupon-comp");
    const used = await coupon(R, "TENOFF");
    const { bill } = await openBill(R, "C-01", 2); // two dishes, subtotal 40000
    const line = bill.lines[0]!;
    await compBillLine(R.T.ownerCtx, bill.id, line.id, "Spilled drink");

    // 10% of the 20000 still payable, not of the 40000 subtotal.
    const result = await applyCouponToBill(R.T.ownerCtx, bill.id, "TENOFF");
    expect(result.discountPaise).toBe(2000);
    const after = await getBill(R.T.ownerCtx, bill.id);
    expect(after.discountPaise).toBe(20000 + 2000); // the comped dish and the coupon
    expect((await redemptions(bill.id)).map((r) => r.discountPaise)).toEqual([2000]);
    expect(await used()).toBe(1);
  });

  it("gives the coupon back when its bill is voided", async () => {
    const R = await restaurant("coupon-void");
    const used = await coupon(R, "TENOFF");
    const { bill } = await openBill(R, "C-01");
    await applyCouponToBill(R.T.ownerCtx, bill.id, "TENOFF");
    expect(await used()).toBe(1);

    // Nothing is given back while the bill is still open.
    expect(await releaseCouponForVoidedBill(R.T.ownerCtx, bill.id)).toEqual({ released: false });
    expect(await used()).toBe(1);

    await voidBill(R.T.ownerCtx, bill.id, "Guest left");
    expect(await releaseCouponForVoidedBill(R.T.ownerCtx, bill.id)).toEqual({ released: true });
    expect(await used()).toBe(0);
    expect(await redemptions(bill.id)).toHaveLength(0);
    // Repeating it gives nothing back twice.
    expect(await releaseCouponForVoidedBill(R.T.ownerCtx, bill.id)).toEqual({ released: false });
    expect(await used()).toBe(0);

    // The same code works on the next bill.
    const next = await openBill(R, "C-02");
    expect((await applyCouponToBill(R.T.ownerCtx, next.bill.id, "TENOFF")).discountPaise).toBe(2000);
    expect(await used()).toBe(1);
  });
});

describe("#59 bill lines keep their ids when the bill is worked out again", () => {
  async function lineIds(billId: string) {
    const rows = await harness.db().owner.db.select().from(billLines).where(eq(billLines.billId, billId));
    return new Map(rows.map((r) => [r.orderLineId, r.id]));
  }

  it("keeps every line id through a discount, a re-open and a new order", async () => {
    const R = await restaurant("stable-ids");
    const { bill, sessionId } = await openBill(R, "L-01", 2);
    const before = await lineIds(bill.id);
    expect(before.size).toBe(2);

    await applyDiscount(R.T.ownerCtx, bill.id, { type: "percent", percentBp: 500, reason: "Regular guest" });
    await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    const afterDiscount = await lineIds(bill.id);
    for (const [orderLineId, id] of before) expect(afterDiscount.get(orderLineId)).toBe(id);
    expect(afterDiscount.size).toBe(2);

    // A third dish adds a line without renumbering the first two.
    const table = (await getTableBoard(R.T.ownerCtx, R.T.branchId)).find((t) => t.sessionId === sessionId)!;
    await order(R, { organizationId: R.T.orgId, branchId: R.T.branchId, tableId: table.tableId, test: false }, `guest-${randomUUID()}`);
    await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    const afterOrder = await lineIds(bill.id);
    expect(afterOrder.size).toBe(3);
    for (const [orderLineId, id] of before) expect(afterOrder.get(orderLineId)).toBe(id);
  });

  it("still comps and voids the right line when the bill was worked out again after the screen loaded", async () => {
    const R = await restaurant("stale-screen");
    const { bill, sessionId } = await openBill(R, "L-01", 2);
    const [first, second] = bill.lines; // what the open screen holds

    // Someone else works the bill out again (a coupon, a discount, or just opening it) before the click.
    await applyDiscount(R.T.ownerCtx, bill.id, { type: "percent", percentBp: 500, reason: "Regular guest" });
    await getOrCreateBillForSession(R.T.ownerCtx, sessionId);

    await compBillLine(R.T.ownerCtx, bill.id, first!.id, "Spilled drink");
    await voidBillLine(R.T.ownerCtx, bill.id, second!.id, "Guest changed their mind");

    const after = await getBill(R.T.ownerCtx, bill.id);
    expect(after.lines.find((l) => l.id === first!.id)).toMatchObject({ status: "comped", netPaise: 0 });
    expect(after.lines.find((l) => l.id === second!.id)).toMatchObject({ status: "voided", netPaise: 0 });
  });
});
