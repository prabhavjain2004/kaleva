import { and, eq, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withPlatformRole, withScope } from "@/lib/db/scope";
import { clearOutboxConsumers } from "@/lib/outbox";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { loadTenantContext, type TenantContext } from "@/modules/access";
import { cancelOrder, confirmOrder } from "@/modules/orders";
import {
  adjustStock,
  createIngredient,
  defaultLocation,
  getRecipe,
  getStockValuation,
  listIngredients,
  listMovements,
  onHandMilli,
  receiveStock,
  registerInventoryConsumer,
  saveBackOfficeSettings,
  saveRecipe,
  stockMovements,
  transferStock,
  updateIngredient,
  wasteStock,
} from "@/modules/inventory";
import { branchItemOverrides } from "@/modules/menu/schema";
import { processEmailJobs, registerMailConsumers } from "@/modules/mail";
import { createPlatformAdmin } from "@/modules/platform";
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  createSupplier,
  getPurchaseOrder,
  listSupplierInvoices,
  markSupplierInvoicePaid,
  receivePurchaseOrder,
  recordSupplierInvoice,
  sendPurchaseOrder,
} from "@/modules/purchasing";
import {
  createExpense,
  createExpenseCategory,
  decideExpense,
  getExpenseSummary,
  listExpenses,
  markExpensePaid,
} from "@/modules/expenses";
import { entitlementOverrides, setFeatureFlagOverride } from "@/modules/subscriptions";
import { createMembership } from "@/modules/tenancy";
import { PASSWORD, makeUser, uniqueEmail } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { makeWorld, openBillAt, orderAt, type World } from "../support/world";

/**
 * Phase 9: stock, purchasing and expenses (Tech_9.1 to Tech_9.3). Built through the real services on
 * Neon, in this file's own schema.
 */
const harness = withTestDatabase();
let w: World;
let admin: { id: string };
let secondAdminCtx: TenantContext;

beforeAll(async () => {
  harness.db();
  clearOutboxConsumers();
  registerInventoryConsumer();
  registerMailConsumers();
  w = await makeWorld("p9a");
  const created = await createPlatformAdmin({ email: uniqueEmail("p9a-super"), name: "Super", password: PASSWORD });
  admin = { id: created.id };
  const other = await makeUser("p9a-second-admin");
  await withScope({ orgId: w.T.orgId, userId: w.T.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: other.id, organizationId: w.T.orgId, kind: "admin" }),
  );
  secondAdminCtx = (await loadTenantContext({ userId: other.id, orgId: w.T.orgId })) as TenantContext;
}, 180_000);

const ctx = () => w.T.ownerCtx;
const branch = () => w.T.branchId;

describe("Stock (Tech_9.1)", () => {
  it("adds an item with opening stock and shows it on the shelf and in the ledger", async () => {
    const { id } = await createIngredient(ctx(), branch(), { name: "Paneer", unit: "kg", openingQuantity: 5, minStock: 1, costPaisePerUnit: 30000 });
    const list = await listIngredients(ctx(), branch());
    const row = list.find((i) => i.id === id)!;
    expect(row).toMatchObject({ name: "Paneer", unit: "kg", onHandMilli: 5000, low: false, negative: false });
    expect(row.valuePaise).toBe(150000);
    const ledger = await listMovements(ctx(), branch(), { ingredientId: id });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ reason: "opening", quantityMilli: 5000 });
    await expect(createIngredient(ctx(), branch(), { name: "paneer", unit: "kg" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createIngredient(ctx(), branch(), { name: "Bad", unit: "stone" })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("receives stock at the delivery's cost and keeps a weighted average", async () => {
    const { id } = await createIngredient(ctx(), branch(), { name: "Flour", unit: "kg", openingQuantity: 10, costPaisePerUnit: 4000 });
    await receiveStock(ctx(), branch(), { ingredientId: id, quantity: 10, unitCostPaise: 6000, note: "Weekly delivery" });
    const row = (await listIngredients(ctx(), branch())).find((i) => i.id === id)!;
    expect(row.costPaisePerUnit).toBe(5000); // (10 x 40 + 10 x 60) / 20 rupees
    expect(row.onHandMilli).toBe(20000);
    const valuation = await getStockValuation(ctx(), branch());
    expect(valuation.items.find((i) => i.ingredientId === id)?.valuePaise).toBe(100000);
    await expect(receiveStock(ctx(), branch(), { ingredientId: id, quantity: 0, unitCostPaise: 100 })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("counts, writes off, and refuses to go below zero unless the Admin allows it", async () => {
    const { id } = await createIngredient(ctx(), branch(), { name: "Oil", unit: "l", openingQuantity: 4 });
    await expect(adjustStock(ctx(), branch(), { ingredientId: id, countedQuantity: 4, reason: "weekly count" })).rejects.toMatchObject({ code: "rule_violation" });
    expect((await adjustStock(ctx(), branch(), { ingredientId: id, countedQuantity: 3.5, reason: "weekly count" })).changeMilli).toBe(-500);
    await expect(adjustStock(ctx(), branch(), { ingredientId: id, countedQuantity: 1, reason: "" })).rejects.toMatchObject({ code: "validation_failed" });

    await wasteStock(ctx(), branch(), { ingredientId: id, quantity: 1, reason: "spilled" });
    await expect(wasteStock(ctx(), branch(), { ingredientId: id, quantity: 10, reason: "spilled" })).rejects.toMatchObject({ code: "rule_violation" });

    await saveBackOfficeSettings(ctx(), { allowNegativeStock: true, purchaseApprovalAbovePaise: null, expenseApprovalAbovePaise: null });
    await wasteStock(ctx(), branch(), { ingredientId: id, quantity: 10, reason: "spilled" });
    expect((await listIngredients(ctx(), branch())).find((i) => i.id === id)?.negative).toBe(true);
    await saveBackOfficeSettings(ctx(), { allowNegativeStock: false, purchaseApprovalAbovePaise: null, expenseApprovalAbovePaise: null });
  });

  it("moves stock between outlets with matching entries on both sides", async () => {
    const { id } = await createIngredient(ctx(), branch(), { name: "Rice", unit: "kg", openingQuantity: 20 });
    await transferStock(ctx(), { fromBranchId: branch(), toBranchId: w.T.secondBranchId, ingredientId: id, quantity: 8 });
    const here = (await listIngredients(ctx(), branch())).find((i) => i.id === id)!;
    const there = (await listIngredients(ctx(), w.T.secondBranchId)).find((i) => i.id === id)!;
    expect(here.onHandMilli).toBe(12000);
    expect(there.onHandMilli).toBe(8000);
    await expect(transferStock(ctx(), { fromBranchId: branch(), toBranchId: branch(), ingredientId: id, quantity: 1 })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(transferStock(ctx(), { fromBranchId: branch(), toBranchId: w.T.secondBranchId, ingredientId: id, quantity: 500 })).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("cannot change the unit's ledger: rows cannot be edited or deleted", async () => {
    const { id } = await createIngredient(ctx(), branch(), { name: "Salt", unit: "kg", openingQuantity: 2 });
    await expect(
      withScope({ orgId: w.T.orgId, userId: w.T.owner.id, branchIds: "*" }, (tx) =>
        tx.update(stockMovements).set({ note: "tampered" }).where(eq(stockMovements.ingredientId, id)),
      ),
    ).rejects.toThrow();
    await expect(
      withScope({ orgId: w.T.orgId, userId: w.T.owner.id, branchIds: "*" }, (tx) =>
        tx.delete(stockMovements).where(eq(stockMovements.ingredientId, id)),
      ),
    ).rejects.toThrow();
  });

  it("switches an item off and renames it", async () => {
    const { id } = await createIngredient(ctx(), branch(), { name: "Chilli", unit: "kg", openingQuantity: 1 });
    await updateIngredient(ctx(), branch(), id, { name: "Red chilli", minStock: 0.5, active: false });
    const row = (await listIngredients(ctx(), branch())).find((i) => i.id === id)!;
    expect(row).toMatchObject({ name: "Red chilli", active: false, minStock: 500 });
  });

  it("refuses a person without stock access, and an outlet without the module", async () => {
    await expect(listIngredients(await w.T.cashierCtx(), branch())).rejects.toMatchObject({ code: "forbidden" });
    // A restaurant whose Inventory has been switched off (an owner stopped it, or the Super Admin turned it off).
    const small = await makeWorld("p9a-small");
    await withPlatformRole({ orgId: small.T.orgId }, (tx) =>
      tx.insert(entitlementOverrides).values({ organizationId: small.T.orgId, featureKey: "inventory", enabled: false }),
    );
    await expect(listIngredients(small.T.ownerCtx, small.T.branchId)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(createSupplier(small.T.ownerCtx, { name: "Nope" })).rejects.toMatchObject({ code: "rule_violation" });
  });
});

describe("Stock follows orders (Tech_9.1.2)", () => {
  let paneerId = "";
  let colaId = "";

  it("uses the recipe when an order is confirmed, once, and never blocks the order", async () => {
    paneerId = (await createIngredient(ctx(), branch(), { name: "Paneer block", unit: "g", openingQuantity: 500, minStock: 300 })).id;
    colaId = (await createIngredient(ctx(), branch(), { name: "Cola bottle", unit: "pcs", openingQuantity: 0 })).id;
    await saveRecipe(ctx(), w.itemId, [
      { ingredientId: paneerId, quantity: 150 },
      { ingredientId: colaId, quantity: 1 },
    ]);
    expect(await getRecipe(ctx(), w.itemId)).toHaveLength(2);
    await expect(saveRecipe(ctx(), w.itemId, [{ ingredientId: paneerId, quantity: 0 }])).rejects.toMatchObject({ code: "validation_failed" });

    // Automatic deduction is off until the restaurant switches it on: nothing moves.
    const t1 = await openBillAt(w, "Stock-off");
    await dispatchPendingOutboxEvents(100);
    expect(await withScope({ orgId: w.T.orgId, branchIds: "*" }, (tx) => onHandMilli(tx, paneerId, branch()))).toBe(500_000);
    void t1;

    await setFeatureFlagOverride(admin.id, w.T.orgId, "inventory_auto_deduct", true);
    const t2 = await openBillAt(w, "Stock-on", 2);
    await dispatchPendingOutboxEvents(100);
    const paneer = await withScope({ orgId: w.T.orgId, branchIds: "*" }, (tx) => onHandMilli(tx, paneerId, branch()));
    expect(paneer).toBe(500_000 - 300_000); // 2 portions x 150 g
    // The cola was at zero, so the order took it below zero: shown, not enforced.
    const cola = (await listIngredients(ctx(), branch())).find((i) => i.id === colaId)!;
    expect(cola.onHandMilli).toBe(-2000);
    expect(cola.negative).toBe(true);

    // The same events again change nothing.
    await dispatchPendingOutboxEvents(100);
    expect(await withScope({ orgId: w.T.orgId, branchIds: "*" }, (tx) => onHandMilli(tx, paneerId, branch()))).toBe(paneer);
    void t2;
  });

  it("gives stock back when an order is cancelled before preparation, and warns when stock runs low", async () => {
    harness.mail.sent.length = 0;
    const before = await withScope({ orgId: w.T.orgId, branchIds: "*" }, (tx) => onHandMilli(tx, paneerId, branch()));
    const table = await w.newTable("Stock-cancel");
    const placed = await orderAt(w, table, 1);
    await confirmOrder(ctx(), placed.order.id);
    await dispatchPendingOutboxEvents(100);
    const during = await withScope({ orgId: w.T.orgId, branchIds: "*" }, (tx) => onHandMilli(tx, paneerId, branch()));
    expect(during).toBe(before - 150_000);

    await cancelOrder(ctx(), placed.order.id, "Guest changed their mind");
    await dispatchPendingOutboxEvents(100);
    const after = await withScope({ orgId: w.T.orgId, branchIds: "*" }, (tx) => onHandMilli(tx, paneerId, branch()));
    expect(after).toBe(before);

    const ledger = await listMovements(ctx(), branch(), { ingredientId: paneerId });
    expect(ledger.map((m) => m.reason)).toEqual(expect.arrayContaining(["order_consumed", "order_restored"]));
    void defaultLocation;
  });

  it("emails the Admins once when an item falls to its alert level", async () => {
    // Paneer started at 500 g with an alert at 300 g and went below it when the second order used 300 g.
    await dispatchPendingOutboxEvents(100);
    await processEmailJobs({ limit: 50 });
    const lowMails = harness.mail.sent.filter((m) => m.tag === "low-stock");
    expect(lowMails.length).toBeGreaterThanOrEqual(1);
    expect(lowMails[0]!.text).toContain("Paneer block");
    expect(lowMails[0]!.text).toContain("unsubscribe");
  });
});

describe("Dishes sold out from stock (issue 43)", () => {
  it("marks a dish sold out only when the restaurant opts in and its ingredient reaches zero", async () => {
    const eggId = (await createIngredient(ctx(), branch(), { name: "Egg tray", unit: "pcs", openingQuantity: 3 })).id;
    await saveRecipe(ctx(), w.itemId, [{ ingredientId: eggId, quantity: 1 }]);
    const soldOut = () =>
      withScope({ orgId: w.T.orgId, branchIds: "*" }, async (tx) => {
        const [row] = await tx
          .select()
          .from(branchItemOverrides)
          .where(and(eq(branchItemOverrides.branchId, branch()), eq(branchItemOverrides.itemId, w.itemId), isNull(branchItemOverrides.variantId)));
        return row?.available === false;
      });

    // Opt-in is off: stock reaches zero and the dish stays on.
    await setFeatureFlagOverride(admin.id, w.T.orgId, "inventory_auto_deduct", true);
    await openBillAt(w, "SoldOut-off", 3);
    await dispatchPendingOutboxEvents(100);
    expect(await soldOut()).toBe(false);

    // Opt-in is on: the order that takes stock from above zero to zero marks it sold out.
    await adjustStock(ctx(), branch(), { ingredientId: eggId, countedQuantity: 2, reason: "Recount" });
    await setFeatureFlagOverride(admin.id, w.T.orgId, "inventory_auto_sold_out", true);
    await openBillAt(w, "SoldOut-on", 2);
    await dispatchPendingOutboxEvents(100);
    expect(await soldOut()).toBe(true);
  });
});

describe("Suppliers and purchase orders (Tech_9.2)", () => {
  let supplierId = "";
  let ingA = "";
  let ingB = "";

  beforeAll(async () => {
    supplierId = (await createSupplier(ctx(), { name: "Fresh Farms", phone: "9876500000", email: "orders@freshfarms.test", gstin: "27AAPFU0939F1ZV" })).id;
    ingA = (await createIngredient(ctx(), branch(), { name: "PO tomatoes", unit: "kg" })).id;
    ingB = (await createIngredient(ctx(), branch(), { name: "PO onions", unit: "kg" })).id;
  });

  it("validates a supplier", async () => {
    await expect(createSupplier(ctx(), { name: "fresh farms" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createSupplier(ctx(), { name: "X" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createSupplier(ctx(), { name: "Bad mail", email: "nope" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createSupplier(ctx(), { name: "Bad tax", gstin: "123" })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("takes an order from draft to sent to received, and stock rises at the delivered cost", async () => {
    const po = await createPurchaseOrder(ctx(), branch(), {
      supplierId,
      expectedOn: "2026-10-30",
      lines: [
        { ingredientId: ingA, quantity: 10, unitCostPaise: 4000 },
        { ingredientId: ingB, quantity: 20, unitCostPaise: 3000 },
      ],
    });
    expect(po.poNumber).toMatch(/^PO-\d{4}$/);
    let detail = await getPurchaseOrder(ctx(), po.id);
    expect(detail).toMatchObject({ status: "draft", totalPaise: 100000 });

    // Nothing can be received before it is sent.
    await expect(receivePurchaseOrder(ctx(), po.id, [{ lineId: detail.lines[0]!.id, quantity: 1 }])).rejects.toMatchObject({ code: "rule_violation" });
    await sendPurchaseOrder(ctx(), po.id);
    await expect(sendPurchaseOrder(ctx(), po.id)).rejects.toMatchObject({ code: "rule_violation" });

    const [la, lb] = detail.lines;
    // More than ordered is refused.
    await expect(receivePurchaseOrder(ctx(), po.id, [{ lineId: la!.id, quantity: 11 }])).rejects.toMatchObject({ code: "rule_violation" });
    // A part delivery, at a different cost than ordered.
    expect(await receivePurchaseOrder(ctx(), po.id, [{ lineId: la!.id, quantity: 6, unitCostPaise: 4500 }])).toEqual({ status: "partially_received" });
    const ingredientsNow = await listIngredients(ctx(), branch());
    expect(ingredientsNow.find((i) => i.id === ingA)).toMatchObject({ onHandMilli: 6000, costPaisePerUnit: 4500 });

    // The rest, then the order is complete.
    expect(await receivePurchaseOrder(ctx(), po.id, [{ lineId: la!.id, quantity: 4 }, { lineId: lb!.id, quantity: 20 }])).toEqual({ status: "received" });
    detail = await getPurchaseOrder(ctx(), po.id);
    expect(detail.status).toBe("received");
    expect(detail.lines.map((l) => l.receivedMilli)).toEqual([10000, 20000]);
    await expect(cancelPurchaseOrder(ctx(), po.id, "too late")).rejects.toMatchObject({ code: "rule_violation" });

    const movements = await listMovements(ctx(), branch(), { ingredientId: ingA });
    expect(movements.filter((m) => m.reason === "purchase_receipt")).toHaveLength(2);
  });

  it("can close an order short and cancel one that has not arrived", async () => {
    const po = await createPurchaseOrder(ctx(), branch(), { supplierId, lines: [{ ingredientId: ingA, quantity: 10, unitCostPaise: 4000 }] });
    await sendPurchaseOrder(ctx(), po.id);
    const detail = await getPurchaseOrder(ctx(), po.id);
    await receivePurchaseOrder(ctx(), po.id, [{ lineId: detail.lines[0]!.id, quantity: 3 }]);
    expect(await receivePurchaseOrder(ctx(), po.id, [], { closeShort: true })).toEqual({ status: "received" });

    const po2 = await createPurchaseOrder(ctx(), branch(), { supplierId, lines: [{ ingredientId: ingB, quantity: 1, unitCostPaise: 100 }] });
    await expect(cancelPurchaseOrder(ctx(), po2.id, "")).rejects.toMatchObject({ code: "validation_failed" });
    await cancelPurchaseOrder(ctx(), po2.id, "Ordered by mistake");
    expect((await getPurchaseOrder(ctx(), po2.id)).status).toBe("cancelled");
    await expect(sendPurchaseOrder(ctx(), po2.id)).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("numbers orders without a repeat even when two are made together", async () => {
    const make = () => createPurchaseOrder(ctx(), branch(), { supplierId, lines: [{ ingredientId: ingA, quantity: 1, unitCostPaise: 100 }] });
    const [x, y] = await Promise.all([make(), make()]);
    expect(x.poNumber).not.toBe(y.poNumber);
  });

  it("validates lines and a switched-off supplier", async () => {
    await expect(createPurchaseOrder(ctx(), branch(), { supplierId, lines: [] })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(
      createPurchaseOrder(ctx(), branch(), {
        supplierId,
        lines: [{ ingredientId: ingA, quantity: 1, unitCostPaise: 1 }, { ingredientId: ingA, quantity: 2, unitCostPaise: 1 }],
      }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("records supplier invoices once and lets them be marked paid", async () => {
    const { id } = await recordSupplierInvoice(ctx(), branch(), { supplierId, invoiceNumber: "FF-100", invoiceDate: "2026-10-22", dueDate: "2026-11-05", amountPaise: 100000 });
    await expect(recordSupplierInvoice(ctx(), branch(), { supplierId, invoiceNumber: "FF-100", invoiceDate: "2026-10-22", amountPaise: 5 })).rejects.toMatchObject({ code: "validation_failed" });
    await markSupplierInvoicePaid(ctx(), id);
    await markSupplierInvoicePaid(ctx(), id); // twice is fine
    const list = await listSupplierInvoices(ctx(), branch());
    expect(list.find((i) => i.id === id)?.status).toBe("paid");
  });
});

describe("Expenses (Tech_9.3)", () => {
  let categoryId = "";

  beforeAll(async () => {
    categoryId = (await createExpenseCategory(ctx(), { name: "Gas" })).id;
  });

  it("records an expense and keeps it out of sales", async () => {
    const e = await createExpense(ctx(), branch(), { categoryId, amountPaise: 120000, expenseDate: "2026-10-20", paymentStatus: "paid", note: "Cylinders" });
    expect(e.approvalStatus).toBe("not_required");
    const list = await listExpenses(ctx(), branch(), { from: "2026-10-01", to: "2026-10-31" });
    expect(list.find((x) => x.id === e.id)).toMatchObject({ categoryName: "Gas", amountPaise: 120000, paymentStatus: "paid" });
    const summary = await getExpenseSummary(ctx(), branch(), { from: "2026-10-01", to: "2026-10-31" });
    expect(summary.totalPaise).toBeGreaterThanOrEqual(120000);
    await expect(createExpense(ctx(), branch(), { categoryId, amountPaise: 0, expenseDate: "2026-10-20", paymentStatus: "paid" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createExpense(ctx(), branch(), { categoryId, amountPaise: 10, expenseDate: "20-10-2026", paymentStatus: "paid" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createExpenseCategory(ctx(), { name: "gas" })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("marks an unpaid expense paid, and flags it overdue", async () => {
    const e = await createExpense(ctx(), branch(), { categoryId, amountPaise: 5000, expenseDate: "2026-09-01", dueDate: "2026-09-10", paymentStatus: "pending" });
    const before = (await listExpenses(ctx(), branch(), { from: "2026-09-01", to: "2026-09-30" })).find((x) => x.id === e.id)!;
    expect(before.overdue).toBe(true);
    await markExpensePaid(ctx(), e.id);
    const after = (await listExpenses(ctx(), branch(), { from: "2026-09-01", to: "2026-09-30" })).find((x) => x.id === e.id)!;
    expect(after).toMatchObject({ paymentStatus: "paid", overdue: false });
  });

  it("holds a big expense for someone else to approve, and nobody approves their own", async () => {
    await saveBackOfficeSettings(ctx(), { allowNegativeStock: false, purchaseApprovalAbovePaise: null, expenseApprovalAbovePaise: 100000 });
    const big = await createExpense(ctx(), branch(), { categoryId, amountPaise: 250000, expenseDate: "2026-10-21", paymentStatus: "pending" });
    expect(big.approvalStatus).toBe("pending");
    await expect(markExpensePaid(ctx(), big.id)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(decideExpense(ctx(), big.id, { approve: true })).rejects.toMatchObject({ code: "forbidden" });
    await decideExpense(secondAdminCtx, big.id, { approve: true });
    await expect(decideExpense(secondAdminCtx, big.id, { approve: true })).rejects.toMatchObject({ code: "rule_violation" });
    await markExpensePaid(ctx(), big.id);

    const rejected = await createExpense(ctx(), branch(), { categoryId, amountPaise: 300000, expenseDate: "2026-10-21", paymentStatus: "pending" });
    await expect(decideExpense(secondAdminCtx, rejected.id, { approve: false })).rejects.toMatchObject({ code: "validation_failed" });
    await decideExpense(secondAdminCtx, rejected.id, { approve: false, note: "Not agreed" });
    const list = await listExpenses(ctx(), branch(), { from: "2026-10-21", to: "2026-10-21" });
    expect(list.find((x) => x.id === rejected.id)?.approvalStatus).toBe("rejected");
    // A rejected expense is left out of the totals.
    const summary = await getExpenseSummary(ctx(), branch(), { from: "2026-10-21", to: "2026-10-21" });
    expect(summary.totalPaise).toBe(250000);
    await saveBackOfficeSettings(ctx(), { allowNegativeStock: false, purchaseApprovalAbovePaise: null, expenseApprovalAbovePaise: null });
  });

  it("is invisible to someone without the permission", async () => {
    await expect(listExpenses(await w.T.cashierCtx(), branch())).rejects.toMatchObject({ code: "forbidden" });
    void and;
  });
});
