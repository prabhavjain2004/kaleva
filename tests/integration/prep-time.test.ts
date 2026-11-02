import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  updateItem,
  type ItemView,
} from "@/modules/menu";
import {
  confirmOrder,
  getSessionTracking,
  listTickets,
  participantTokenFor,
  placeOrder,
  type TableContext,
} from "@/modules/orders";
import { saveOrderingSettings } from "@/modules/outlets";
import { createTable, getTableQr } from "@/modules/tables";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Preparation time on orders (issue #78). The dish's minutes are copied onto the order line when it is placed, so editing the menu
 * afterwards never changes an order already made. An order's estimate is the longest dish, and a dish with no value gives no estimate.
 */
const harness = withTestDatabase();

let T: Tenant;
let categoryId: string;
let slow: ItemView;
let quick: ItemView;
let plain: ItemView;

async function newTable(label: string): Promise<TableContext> {
  const table = await createTable(T.ownerCtx, T.branchId, { label, seats: 4 });
  await getTableQr(T.ownerCtx, table.id);
  return { organizationId: T.orgId, branchId: T.branchId, tableId: table.id, test: false };
}

async function publishedDish(name: string, prepMinutes: number | null): Promise<ItemView> {
  const item = await createItem(T.ownerCtx, {
    categoryId,
    name,
    dietaryMark: "veg",
    taxRateName: "No tax",
    prepMinutes,
    variants: [{ name: "Standard", pricePaise: 10000 }],
  });
  await setItemStatus(T.ownerCtx, item.id, "published");
  return item;
}

async function order(table: TableContext, dishes: ItemView[]) {
  const guestKey = `guest-${randomUUID()}`;
  const placed = await placeOrder(table, null, guestKey, {
    cart: { lines: dishes.map((d) => ({ itemId: d.id, variantId: d.variants[0]!.id, quantity: 1 })) },
    customer: { name: "Table Guest", phone: "9876543210" },
  });
  return { orderId: placed.order.id, guestToken: participantTokenFor(guestKey, table.tableId) };
}

describe("preparation time on orders (issue #78)", () => {
  it("sets up a restaurant that confirms orders, and three dishes", async () => {
    harness.db();
    T = await makeTenant("preptime");
    await saveOrderingSettings(T.ownerCtx, T.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });
    const cat = await createCategory(T.ownerCtx, { name: "Prep time" });
    categoryId = cat.id;
    await setCategoryStatus(T.ownerCtx, cat.id, "published");
    slow = await publishedDish("Dal Makhani", 20);
    quick = await publishedDish("Papad", 10);
    plain = await publishedDish("Water", null);
  });

  it("gives an order the longest dish as its estimate, and the kitchen ticket the same", async () => {
    const table = await newTable("P-01");
    const { orderId, guestToken } = await order(table, [quick, slow]);
    await confirmOrder(T.ownerCtx, orderId);

    const tracking = await getSessionTracking(table, guestToken);
    const view = tracking.orders.find((o) => o.id === orderId)!;
    expect(view.estimateMinutes).toBe(20);
    expect(view.confirmedAt).not.toBeNull();

    const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.orderId === orderId)!;
    expect(ticket.estimateMinutes).toBe(20);
    expect(ticket.items.map((i) => i.prepMinutes).sort()).toEqual([10, 20]);
  });

  it("gives no estimate when no dish has a time, and never shows zero", async () => {
    const table = await newTable("P-02");
    const { orderId, guestToken } = await order(table, [plain]);
    const view = (await getSessionTracking(table, guestToken)).orders.find((o) => o.id === orderId)!;
    expect(view.estimateMinutes).toBeNull();
    expect(view.confirmedAt).toBeNull();
  });

  it("keeps an order's estimate when the dish is edited afterwards", async () => {
    const table = await newTable("P-03");
    const { orderId, guestToken } = await order(table, [slow]);
    await confirmOrder(T.ownerCtx, orderId);

    await updateItem(T.ownerCtx, slow.id, { prepMinutes: 5 });

    const view = (await getSessionTracking(table, guestToken)).orders.find((o) => o.id === orderId)!;
    expect(view.estimateMinutes).toBe(20);
    const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.orderId === orderId)!;
    expect(ticket.estimateMinutes).toBe(20);

    // A new order is made with the new time.
    const fresh = await newTable("P-04");
    const next = await order(fresh, [slow]);
    const later = (await getSessionTracking(fresh, next.guestToken)).orders.find((o) => o.id === next.orderId)!;
    expect(later.estimateMinutes).toBe(5);
  });
});
