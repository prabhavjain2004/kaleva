import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createCategory, createItem, setCategoryStatus, setItemStatus, type ItemView } from "@/modules/menu";
import {
  ORDER_TIMEOUT_MESSAGE,
  confirmOrder,
  declineExpiredOrders,
  declineOrder,
  getSessionTracking,
  listTickets,
  markOrderServed,
  participantTokenFor,
  placeOrder,
  transitionTicket,
  type TableContext,
} from "@/modules/orders";
import { orders, preparationTickets } from "@/modules/orders/schema";
import { saveOrderingSettings } from "@/modules/outlets";
import { createTable, getTableQr } from "@/modules/tables";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Orders inbox rules (issues #58, #57, #39). Every dish costs 200 rupees with no tax. The cashier access level can view orders but
 * cannot update kitchen tickets.
 */
const harness = withTestDatabase();
let T: Tenant;
let item: ItemView;
let tableCounter = 0;

async function newTable(): Promise<TableContext> {
  tableCounter += 1;
  const table = await createTable(T.ownerCtx, T.branchId, { label: `R${tableCounter}`, seats: 4 });
  await getTableQr(T.ownerCtx, table.id);
  return { organizationId: T.orgId, branchId: T.branchId, tableId: table.id, test: false };
}

async function setConfirmation(required: boolean, timeoutMinutes = 5) {
  await saveOrderingSettings(T.ownerCtx, T.branchId, {
    orderConfirmationRequired: required,
    confirmationTimeoutMinutes: timeoutMinutes,
    orderingEnabled: true,
    staleSessionAlertHours: 4,
  });
}

async function place(table: TableContext, guestKey = `guest-${randomUUID()}`) {
  const placed = await placeOrder(table, null, guestKey, {
    cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Inbox Guest", phone: "9876543210" },
  });
  return { order: placed.order, guestKey, table };
}

/** Pretends an order was placed `minutes` ago. */
async function age(orderId: string, minutes: number) {
  await harness
    .db()
    .owner.db.update(orders)
    .set({ placedAt: new Date(Date.now() - minutes * 60_000) })
    .where(eq(orders.id, orderId));
}

async function statusOf(orderId: string) {
  const [row] = await harness.db().owner.db.select().from(orders).where(eq(orders.id, orderId));
  return row!;
}

beforeAll(async () => {
  harness.db();
  T = await makeTenant("inbox-rules");
  const cat = await createCategory(T.ownerCtx, { name: "Inbox" });
  item = await createItem(T.ownerCtx, {
    categoryId: cat.id,
    name: "Crispy Corn",
    dietaryMark: "veg",
    taxRateName: "No tax",
    variants: [{ name: "Standard", pricePaise: 20000 }],
  });
  await setCategoryStatus(T.ownerCtx, cat.id, "published");
  await setItemStatus(T.ownerCtx, item.id, "published");
}, 240_000);

describe("#58 only someone who can update tickets can mark an order served", () => {
  it("refuses a user who can only view orders, and leaves the order and its tickets alone", async () => {
    await setConfirmation(false);
    const table = await newTable();
    const { order } = await place(table);
    const tickets = await listTickets(T.ownerCtx, T.branchId);
    for (const t of tickets.filter((x) => x.orderId === order.id)) {
      await transitionTicket(T.ownerCtx, t.id, "preparing");
      await transitionTicket(T.ownerCtx, t.id, "ready");
    }

    const cashierCtx = await T.cashierCtx(); // has orders.view, not tickets.update
    await expect(markOrderServed(cashierCtx, order.id)).rejects.toMatchObject({ code: "forbidden" });
    expect((await statusOf(order.id)).status).toBe("ready");
    const rows = await harness.db().owner.db.select().from(preparationTickets).where(eq(preparationTickets.orderId, order.id));
    expect(rows.every((r) => r.servedAt === null)).toBe(true);

    // Someone who can update tickets can.
    await markOrderServed(T.ownerCtx, order.id);
    expect((await statusOf(order.id)).status).toBe("served");
  });
});

describe("#57 an order nobody confirms is declined, with a message the guest sees", () => {
  it("declines an order left past twice its alert time and leaves the rest alone", async () => {
    await setConfirmation(true, 5);
    const stale = await place(await newTable());
    const late = await place(await newTable()); // Late flag showing, but staff still have time
    const fresh = await place(await newTable());
    const confirmedInTime = await place(await newTable());
    await age(stale.order.id, 11); // past 2 x 5 minutes
    await age(late.order.id, 7); // past 5, not past 10
    await age(fresh.order.id, 1);
    await age(confirmedInTime.order.id, 30);
    await confirmOrder(T.ownerCtx, confirmedInTime.order.id);

    const result = await declineExpiredOrders();
    expect(result.declined).toBeGreaterThanOrEqual(1);
    const declined = await statusOf(stale.order.id);
    expect(declined.status).toBe("rejected");
    expect(declined.rejectedReason).toBe(ORDER_TIMEOUT_MESSAGE);
    expect((await statusOf(late.order.id)).status).toBe("pending_confirmation");
    expect((await statusOf(fresh.order.id)).status).toBe("pending_confirmation");
    expect((await statusOf(confirmedInTime.order.id)).status).not.toBe("rejected");

    // The guest sees what happened.
    const tracking = await getSessionTracking(stale.table, participantTokenFor(stale.guestKey, stale.table.tableId));
    expect(tracking.orders.find((o) => o.id === stale.order.id)).toMatchObject({
      status: "rejected",
      rejectedReason: ORDER_TIMEOUT_MESSAGE,
    });

    // Running it again changes nothing, and nothing reached the kitchen.
    expect((await declineExpiredOrders()).declined).toBe(0);
    const kitchen = await listTickets(T.ownerCtx, T.branchId);
    expect(kitchen.some((t) => t.orderId === stale.order.id)).toBe(false);
  });
});

describe("#39 an order sent straight to the kitchen can be declined with a reason until the kitchen starts it", () => {
  it("declines a confirmed order, cancels its tickets and shows the guest the reason", async () => {
    await setConfirmation(false);
    const table = await newTable();
    const { order, guestKey } = await place(table);
    expect((await statusOf(order.id)).status).toBe("confirmed");

    await declineOrder(T.ownerCtx, order.id, "Item unavailable", "We ran out of corn");

    const after = await statusOf(order.id);
    expect(after.status).toBe("rejected");
    expect(after.rejectedReason).toBe("Item unavailable: We ran out of corn");
    const rows = await harness.db().owner.db.select().from(preparationTickets).where(eq(preparationTickets.orderId, order.id));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.status === "cancelled")).toBe(true);
    const tracking = await getSessionTracking(table, participantTokenFor(guestKey, table.tableId));
    expect(tracking.orders.find((o) => o.id === order.id)).toMatchObject({
      status: "rejected",
      rejectedReason: "Item unavailable: We ran out of corn",
    });
  });

  it("refuses once the kitchen has started, and for someone who cannot confirm orders", async () => {
    await setConfirmation(false);
    const table = await newTable();
    const { order } = await place(table);

    const waiterOnly = await T.cashierCtx(); // the cashier access level has no orders.confirm
    await expect(declineOrder(waiterOnly, order.id, "Item unavailable")).rejects.toMatchObject({ code: "forbidden" });

    const tickets = (await listTickets(T.ownerCtx, T.branchId)).filter((t) => t.orderId === order.id);
    await transitionTicket(T.ownerCtx, tickets[0]!.id, "preparing");
    await expect(declineOrder(T.ownerCtx, order.id, "Item unavailable")).rejects.toMatchObject({ code: "rule_violation" });
    expect((await statusOf(order.id)).status).toBe("in_preparation");
  });
});
