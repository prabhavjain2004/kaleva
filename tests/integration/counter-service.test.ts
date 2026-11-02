import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { resetEnvCache } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { assignPermissionSet, loadTenantContext, type TenantContext } from "@/modules/access";
import { bills, payments } from "@/modules/billing";
import {
  createCategory,
  createItem,
  getBuilderMenu,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  getCounterBoard,
  getSessionTracking,
  markCounterOrderCollected,
  markCounterOrderReady,
  participantTokenFor,
  placeOrder,
  placeStaffOrder,
  type TableContext,
} from "@/modules/orders";
import { saveOrderingSettings } from "@/modules/outlets";
import { saveProfile } from "@/modules/onboarding";
import { createCounterQr, createTable, getCounterQr, getTableQr, listQrCards, resolveQrToken } from "@/modules/tables";
import { createMembership } from "@/modules/tenancy";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { preparationTickets } from "@/modules/orders/schema";
import { orders, sessionParticipants, tableSessions } from "../support/tables";

/**
 * Counter service (docs/counter-service.md): one Counter QR, a separate order and a small token for every guest, two taps on the
 * counter board, and no payment before the order. The Neon-backed checks for the whole feature.
 */
const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;
let tikka: ItemView;
let counter: TableContext;
let cashierCtx: TenantContext;
let kitchenCtx: TenantContext;

const key = () => `counter-${randomUUID()}`;
const cart = (quantity = 1) => ({
  lines: [{ itemId: tikka.id, variantId: tikka.variants[1]!.id, quantity }],
});

async function expectApp(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    return e as AppError;
  }
  throw new Error(`expected AppError ${code}`);
}

/** Another restaurant is turned away as "not found" or "forbidden", whichever check is reached first. */
async function expectRefused(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect(["not_found", "forbidden"]).toContain((e as AppError).code);
    return;
  }
  throw new Error("expected the cross-tenant call to be refused");
}

const inOrg = <T>(fn: Parameters<typeof withScope>[1]) =>
  withScope({ orgId: A.orgId, branchIds: "*" }, fn) as Promise<T>;

/** A guest at the counter. `deviceToken` is the cookie from the guest's earlier order, if any. */
async function guestOrders(name: string, deviceToken: string | null = null, phone?: string) {
  const k = key();
  const result = await placeOrder(counter, deviceToken, k, {
    cart: cart(),
    customer: phone ? { name, phone } : { name },
  });
  return { ...result, deviceToken: participantTokenFor(k, counter.tableId) };
}

async function orderRow(orderId: string) {
  const [row] = await inOrg<(typeof orders.$inferSelect)[]>((tx) =>
    tx.select().from(orders).where(eq(orders.id, orderId)),
  );
  return row!;
}

beforeAll(async () => {
  // These tests use the typed name at the counter, which is how ordering works when Google sign-in is not configured. The
  // developer's own .env may have Google set, so it is switched off for this file.
  process.env.GOOGLE_CLIENT_ID = "";
  process.env.GOOGLE_CLIENT_SECRET = "";
  resetEnvCache();
  harness.db();
  A = await makeTenant("counter-a");
  B = await makeTenant("counter-b");
  const cat = await createCategory(A.ownerCtx, { name: "Snacks" });
  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  tikka = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Samosa",
    dietaryMark: "veg",
    taxRateName: "No tax",
    variants: [
      { name: "One", pricePaise: 1500 },
      { name: "Two", pricePaise: 2800 },
    ],
  });
  await setItemStatus(A.ownerCtx, tikka.id, "published");
  tikka = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === tikka.id)!;

  cashierCtx = await A.cashierCtx();
  const kitchen = await makeUser("counter-kitchen");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: kitchen.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, kitchen.id, {
    permissionSetId: A.sets["kitchen_station"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  kitchenCtx = (await loadTenantContext({ userId: kitchen.id, orgId: A.orgId })) as TenantContext;

  // Confirmation is on for the restaurant, to prove the counter ignores it.
  await saveOrderingSettings(A.ownerCtx, A.branchId, {
    orderConfirmationRequired: true,
    confirmationTimeoutMinutes: 5,
    orderingEnabled: true,
    staleSessionAlertHours: 4,
  });
  await saveProfile(A.ownerCtx, { serviceStyle: "counter" });
  await createCounterQr(A.ownerCtx, A.branchId);
  const qr = await getCounterQr(A.ownerCtx, A.branchId);
  counter = {
    organizationId: A.orgId,
    branchId: A.branchId,
    tableId: qr!.tableId,
    test: false,
  };
}, 240_000);

describe("the Counter QR", () => {
  it("is made once, scans to the walk-up point and is listed as Counter", async () => {
    expect((await createCounterQr(A.ownerCtx, A.branchId)).created).toBe(false);
    const qr = await getCounterQr(A.ownerCtx, A.branchId);
    expect(qr?.label).toBe("Counter");
    const scanned = await resolveQrToken(qr!.url.split("/t/")[1] as string);
    expect(scanned).toMatchObject({ kind: "walk_up", branchId: A.branchId });
    const cards = await listQrCards(A.ownerCtx, A.branchId);
    expect(cards.filter((c) => c.label === "Counter")).toHaveLength(1);
  });

  it("is refused to another restaurant", async () => {
    await expectRefused(createCounterQr(B.ownerCtx, A.branchId));
    await expectRefused(getCounterQr(B.ownerCtx, A.branchId));
  });

  it("keeps a real table's QR as a table", async () => {
    const table = await createTable(A.ownerCtx, A.branchId, { label: "T1", seats: 2 });
    const qr = await getTableQr(A.ownerCtx, table.id);
    expect(await resolveQrToken(qr.url.split("/t/")[1] as string)).toMatchObject({ kind: "table" });
  });
});

describe("ordering with the Counter QR", () => {
  it("needs only a name, goes straight to the board and is given token 1, 2, 3", async () => {
    const one = await guestOrders("Asha");
    const two = await guestOrders("Ravi");
    expect(one.order.tokenNumber).toBe(1);
    expect(two.order.tokenNumber).toBe(2);
    const row = await orderRow(one.order.id);
    // The restaurant asks for confirmation, but the counter never waits for it.
    expect(row).toMatchObject({ status: "confirmed", confirmationRequired: false, tokenNumber: 1 });
    const tickets = await inOrg<{ orderNumber: number }[]>((tx) =>
      tx.select().from(preparationTickets).where(eq(preparationTickets.orderId, one.order.id)),
    );
    // The kitchen calls the order by the same small token.
    expect(tickets[0]?.orderNumber).toBe(1);
  });

  it("gives every guest a session of their own, with no number stored when none was given", async () => {
    const asha = await guestOrders("Meera");
    const ravi = await guestOrders("Kabir");
    const a = await orderRow(asha.order.id);
    const r = await orderRow(ravi.order.id);
    expect(a.tableSessionId).not.toBe(r.tableSessionId);
    const people = await inOrg<(typeof sessionParticipants.$inferSelect)[]>((tx) =>
      tx.select().from(sessionParticipants).where(eq(sessionParticipants.id, a.participantId)),
    );
    expect(people[0]).toMatchObject({ displayName: "Meera", phoneEncrypted: "", phoneHash: "none" });
    const sessions = await inOrg<(typeof tableSessions.$inferSelect)[]>((tx) =>
      tx.select().from(tableSessions).where(eq(tableSessions.id, a.tableSessionId)),
    );
    expect(sessions[0]).toMatchObject({ solo: true, status: "open" });
  });

  it("stores a number when the guest chose to give one, and refuses a bad one", async () => {
    const guest = await guestOrders("Divya", null, "98765 43210");
    const row = await orderRow(guest.order.id);
    const [person] = await inOrg<(typeof sessionParticipants.$inferSelect)[]>((tx) =>
      tx.select().from(sessionParticipants).where(eq(sessionParticipants.id, row.participantId)),
    );
    expect(person?.phoneEncrypted.startsWith("v1.")).toBe(true);
    await expectApp(guestOrders("Nitin", null, "12345"), "validation_failed");
  });

  it("lets a guest follow their own order, and nobody else's", async () => {
    const mine = await guestOrders("Tara");
    const other = await guestOrders("Uma");
    const tracking = await getSessionTracking(counter, mine.deviceToken);
    expect(tracking.orders.map((o) => o.id)).toEqual([mine.order.id]);
    expect(tracking.orders[0]?.tokenNumber).toBe(mine.order.tokenNumber);
    expect((await getSessionTracking(counter, other.deviceToken)).orders.map((o) => o.id)).toEqual([other.order.id]);
  });

  it("keeps a guest to one order at a time, until it is collected", async () => {
    const first = await guestOrders("Vikram");
    await expectApp(guestOrders("Vikram", first.deviceToken), "rule_violation");
    await markCounterOrderReady(A.ownerCtx, first.order.id);
    await expectApp(guestOrders("Vikram", first.deviceToken), "rule_violation");
    await markCounterOrderCollected(A.ownerCtx, first.order.id);
    const again = await guestOrders("Vikram", first.deviceToken);
    expect(again.order.tokenNumber).not.toBeNull();
  });

  it("returns the same order for a retry of the same request", async () => {
    const k = key();
    const body = { cart: cart(), customer: { name: "Wasim" } };
    const first = await placeOrder(counter, null, k, body);
    const retry = await placeOrder(counter, null, k, body);
    expect(retry.order.id).toBe(first.order.id);
    expect(retry.order.tokenNumber).toBe(first.order.tokenNumber);
  });
});

describe("tokens", () => {
  it("are shared between guests' orders and staff orders, never twice while in use", async () => {
    const guest = await guestOrders("Yash");
    const staff = await placeStaffOrder(A.ownerCtx, key(), {
      branchId: A.branchId,
      serviceType: "takeaway",
      cart: cart(),
    });
    expect(staff.tokenNumber).not.toBe(guest.order.tokenNumber);
    const held = await inOrg<{ token: number | null }[]>((tx) =>
      tx.select({ token: orders.tokenNumber }).from(orders).where(and(eq(orders.branchId, A.branchId), eq(orders.status, "confirmed"))),
    );
    const tokens = held.map((h) => h.token).filter((t): t is number => t !== null);
    expect(new Set(tokens).size).toBe(tokens.length);
    expect(Math.max(...tokens)).toBeLessThanOrEqual(999);
  });

  it("are not given to a table order", async () => {
    const table = await createTable(A.ownerCtx, A.branchId, { label: "T2", seats: 2 });
    const qr = await getTableQr(A.ownerCtx, table.id);
    const ctx: TableContext = { organizationId: A.orgId, branchId: A.branchId, tableId: table.id, test: false };
    expect(qr.url).toContain("/t/");
    const placed = await placeOrder(ctx, null, key(), { cart: cart(), customer: { name: "Zoya", phone: "98765 43210" } });
    expect(placed.order.tokenNumber).toBeNull();
  });
});

describe("the counter board", () => {
  it("shows an order as making, then ready, then it leaves the board", async () => {
    const guest = await guestOrders("Aarav");
    let board = await getCounterBoard(A.ownerCtx, A.branchId);
    expect(board.making.map((c) => c.orderId)).toContain(guest.order.id);
    expect(board.ready.map((c) => c.orderId)).not.toContain(guest.order.id);
    const card = board.making.find((c) => c.orderId === guest.order.id)!;
    expect(card).toMatchObject({ token: guest.order.tokenNumber, guestName: "Aarav", kind: "walk_up", totalPaise: 2800 });

    await markCounterOrderReady(A.ownerCtx, guest.order.id);
    board = await getCounterBoard(A.ownerCtx, A.branchId);
    expect(board.ready.map((c) => c.orderId)).toContain(guest.order.id);
    expect(board.making.map((c) => c.orderId)).not.toContain(guest.order.id);
    expect((await orderRow(guest.order.id)).status).toBe("ready");
    const tickets = await inOrg<{ status: string }[]>((tx) =>
      tx.select().from(preparationTickets).where(eq(preparationTickets.orderId, guest.order.id)),
    );
    expect(tickets.every((t) => t.status === "ready")).toBe(true);

    await markCounterOrderCollected(A.ownerCtx, guest.order.id);
    board = await getCounterBoard(A.ownerCtx, A.branchId);
    expect([...board.making, ...board.ready].map((c) => c.orderId)).not.toContain(guest.order.id);
  });

  it("shows orders staff took, without a name, with the same token", async () => {
    const staff = await placeStaffOrder(A.ownerCtx, key(), {
      branchId: A.branchId,
      serviceType: "walk_up",
      cart: cart(2),
    });
    const board = await getCounterBoard(A.ownerCtx, A.branchId);
    const card = board.making.find((c) => c.orderId === staff.orderId);
    expect(card).toMatchObject({ token: staff.tokenNumber, guestName: null, totalPaise: 5600 });
  });

  it("frees a token for the next guest once the order is collected", async () => {
    const first = await placeStaffOrder(A.ownerCtx, key(), { branchId: A.branchId, serviceType: "walk_up", cart: cart() });
    await markCounterOrderReady(A.ownerCtx, first.orderId);
    await markCounterOrderCollected(A.ownerCtx, first.orderId);
    const held = await inOrg<{ token: number | null }[]>((tx) =>
      tx.select({ token: orders.tokenNumber }).from(orders).where(and(eq(orders.branchId, A.branchId), eq(orders.status, "confirmed"))),
    );
    expect(held.map((h) => h.token)).not.toContain(first.tokenNumber);
  });

  it("is open to people who take orders, make food or take money, and to no other restaurant", async () => {
    await getCounterBoard(cashierCtx, A.branchId);
    await getCounterBoard(kitchenCtx, A.branchId);
    await expectRefused(getCounterBoard(B.ownerCtx, A.branchId));
  });
});

describe("collecting an order", () => {
  it("takes the payment, closes the guest's session and gives an invoice number", async () => {
    const guest = await guestOrders("Bhavna");
    await markCounterOrderReady(A.ownerCtx, guest.order.id);
    const done = await markCounterOrderCollected(cashierCtx, guest.order.id);
    expect(done).toMatchObject({ status: "collected", paidPaise: 2800 });
    expect(done.invoiceNumber).toBeTruthy();

    const row = await orderRow(guest.order.id);
    expect(row.status).toBe("settled");
    const [session] = await inOrg<(typeof tableSessions.$inferSelect)[]>((tx) =>
      tx.select().from(tableSessions).where(eq(tableSessions.id, row.tableSessionId)),
    );
    expect(session).toMatchObject({ status: "closed", closeReason: "paid" });
    const [bill] = await inOrg<(typeof bills.$inferSelect)[]>((tx) =>
      tx.select().from(bills).where(eq(bills.tableSessionId, row.tableSessionId)),
    );
    expect(bill).toMatchObject({ status: "paid", paidPaise: 2800, duePaise: 0 });
    const tracking = await getSessionTracking(counter, guest.deviceToken);
    expect(tracking.state).toBe("closed");
  });

  it("records how the guest paid, and the change for cash", async () => {
    const guest = await guestOrders("Divya");
    await markCounterOrderReady(A.ownerCtx, guest.order.id);
    const done = await markCounterOrderCollected(cashierCtx, guest.order.id, { method: "cash", tenderedPaise: 5000 });
    expect(done).toMatchObject({ status: "collected", paidPaise: 2800 });
    const row = await orderRow(guest.order.id);
    const taken = await inOrg<{ method: string; changePaise: number | null }[]>((tx) =>
      tx
        .select({ method: payments.method, changePaise: payments.changePaise })
        .from(payments)
        .innerJoin(bills, eq(bills.id, payments.billId))
        .where(eq(bills.tableSessionId, row.tableSessionId)),
    );
    expect(taken).toEqual([{ method: "cash", changePaise: 2200 }]);
  });

  it("records UPI as UPI, and still records \"other\" when nothing is said", async () => {
    const upi = await guestOrders("Eshan");
    await markCounterOrderReady(A.ownerCtx, upi.order.id);
    await markCounterOrderCollected(cashierCtx, upi.order.id, { method: "upi_manual" });
    const plain = await guestOrders("Farah");
    await markCounterOrderReady(A.ownerCtx, plain.order.id);
    await markCounterOrderCollected(cashierCtx, plain.order.id);
    const methodOf = async (orderId: string) => {
      const row = await orderRow(orderId);
      const [p] = await inOrg<{ method: string }[]>((tx) =>
        tx
          .select({ method: payments.method })
          .from(payments)
          .innerJoin(bills, eq(bills.id, payments.billId))
          .where(eq(bills.tableSessionId, row.tableSessionId)),
      );
      return p?.method;
    };
    expect(await methodOf(upi.order.id)).toBe("upi_manual");
    expect(await methodOf(plain.order.id)).toBe("other");
  });

  it("is safe to tap twice", async () => {
    const guest = await guestOrders("Chirag");
    await markCounterOrderReady(A.ownerCtx, guest.order.id);
    await markCounterOrderCollected(A.ownerCtx, guest.order.id);
    await expectApp(markCounterOrderReady(A.ownerCtx, guest.order.id), "rule_violation");
    expect((await markCounterOrderCollected(A.ownerCtx, guest.order.id)).status).toBe("collected");
    // Tapping again took no second payment.
    const row = await orderRow(guest.order.id);
    const taken = await inOrg<{ id: string }[]>((tx) =>
      tx
        .select({ id: payments.id })
        .from(payments)
        .innerJoin(bills, eq(bills.id, payments.billId))
        .where(eq(bills.tableSessionId, row.tableSessionId)),
    );
    expect(taken).toHaveLength(1);
  });

  it("asks for Ready first", async () => {
    const guest = await guestOrders("Disha");
    await expectApp(markCounterOrderCollected(A.ownerCtx, guest.order.id), "rule_violation");
  });

  it("is not for the kitchen, who make food but do not take money", async () => {
    const guest = await guestOrders("Esha");
    await markCounterOrderReady(kitchenCtx, guest.order.id);
    await expectApp(markCounterOrderCollected(kitchenCtx, guest.order.id), "forbidden");
  });

  it("refuses another restaurant's order", async () => {
    const guest = await guestOrders("Farhan");
    await expectApp(markCounterOrderReady(B.ownerCtx, guest.order.id), "not_found");
    await expectApp(markCounterOrderCollected(B.ownerCtx, guest.order.id), "not_found");
  });

  it("leaves table orders to the kitchen screen", async () => {
    const table = await createTable(A.ownerCtx, A.branchId, { label: "T3", seats: 2 });
    const ctx: TableContext = { organizationId: A.orgId, branchId: A.branchId, tableId: table.id, test: false };
    const placed = await placeOrder(ctx, null, key(), { cart: cart(), customer: { name: "Gita", phone: "98765 43210" } });
    await expectApp(markCounterOrderReady(A.ownerCtx, placed.order.id), "rule_violation");
  });
});
