import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { assignPermissionSet, type TenantContext, loadTenantContext } from "@/modules/access";
import {
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  getBuilderMenu,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  getTableBoard,
  listOrderableTables,
  loadStaffOrderMenu,
  placeOrder,
  placeStaffOrder,
  participantTokenFor,
  requestBill,
  type StaffOrderInput,
} from "@/modules/orders";
import { saveOrderingSettings } from "@/modules/outlets";
import { createMembership } from "@/modules/tenancy";
import { createTable, getTableQr, listTables } from "@/modules/tables";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { preparationTickets } from "@/modules/orders/schema";
import {
  orderStatusHistory,
  orders,
  sessionParticipants,
  tableSessions,
  tables,
} from "../support/tables";

/**
 * Staff placing orders for guests: for a table (joining the guests' own session), for a walk-up guest and for takeaway.
 */
const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;
let tikka: ItemView;
let cashierCtx: TenantContext;
let kitchenCtx: TenantContext;
let tableNo = 0;

const key = () => `staff-${randomUUID()}`;
const lines = (quantity = 2) => [
  { itemId: tikka.id, variantId: tikka.variants[1]!.id, quantity },
];
const order = (extra: Partial<StaffOrderInput> & Pick<StaffOrderInput, "serviceType">): StaffOrderInput => ({
  branchId: A.branchId,
  cart: { lines: lines() },
  ...extra,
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

async function newTable(label?: string) {
  tableNo += 1;
  return createTable(A.ownerCtx, A.branchId, { label: label ?? `S${tableNo}`, seats: 4 });
}

const inOrg = <T>(fn: Parameters<typeof withScope>[1]) =>
  withScope({ orgId: A.orgId, branchIds: "*" }, fn) as Promise<T>;

beforeAll(async () => {
  harness.db();
  A = await makeTenant("staff-orders-a");
  B = await makeTenant("staff-orders-b");
  const cat = await createCategory(A.ownerCtx, { name: "Starters" });
  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  tikka = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "No tax",
    variants: [
      { name: "Half", pricePaise: 18000 },
      { name: "Full", pricePaise: 32000 },
    ],
  });
  const dips = await createGroup(A.ownerCtx, {
    name: "Dips",
    minSelect: 0,
    maxSelect: 2,
    modifiers: [{ name: "Mint", priceDeltaPaise: 1000 }],
  });
  await attachGroup(A.ownerCtx, tikka.id, dips.id);
  await setItemStatus(A.ownerCtx, tikka.id, "published");
  tikka = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === tikka.id)!;

  cashierCtx = await A.cashierCtx();
  const kitchen = await makeUser("staff-orders-kitchen");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: kitchen.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, kitchen.id, {
    permissionSetId: A.sets["kitchen_station"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  kitchenCtx = (await loadTenantContext({ userId: kitchen.id, orgId: A.orgId })) as TenantContext;
}, 240_000);

describe("who may place orders for guests", () => {
  it("lets the owner and the cashier, and keeps kitchen staff out", async () => {
    const t = await newTable();
    await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "dine_in", tableId: t.id }));
    await placeStaffOrder(cashierCtx, key(), order({ serviceType: "takeaway" }));
    await expectApp(
      placeStaffOrder(kitchenCtx, key(), order({ serviceType: "takeaway" })),
      "forbidden",
    );
    await expectApp(listOrderableTables(kitchenCtx, A.branchId), "forbidden");
    await expectApp(loadStaffOrderMenu(kitchenCtx, A.branchId), "forbidden");
  });

  it("refuses another restaurant's outlet and table", async () => {
    const t = await newTable();
    await expectApp(
      placeStaffOrder(B.ownerCtx, key(), order({ serviceType: "takeaway" })),
      "not_found",
    );
    await expectApp(
      placeStaffOrder(
        B.ownerCtx,
        key(),
        order({ branchId: B.branchId, serviceType: "dine_in", tableId: t.id }),
      ),
      "not_found",
    );
  });
});

describe("a table order", () => {
  it("goes straight to the kitchen, priced by the server", async () => {
    const t = await newTable();
    const result = await placeStaffOrder(
      A.ownerCtx,
      key(),
      order({ serviceType: "dine_in", tableId: t.id, guestName: "Asha" }),
    );
    expect(result).toMatchObject({ serviceType: "dine_in", totalPaise: 64000, guestName: "Asha" });
    const [row] = await inOrg<(typeof orders.$inferSelect)[]>((tx) =>
      tx.select().from(orders).where(eq(orders.id, result.orderId)),
    );
    expect(row).toMatchObject({ status: "confirmed", tableId: t.id, isTest: false, totalPaise: 64000 });
    const tickets = await inOrg<{ id: string }[]>((tx) =>
      tx.select({ id: preparationTickets.id }).from(preparationTickets).where(eq(preparationTickets.orderId, result.orderId)),
    );
    expect(tickets.length).toBeGreaterThan(0);
    const history = await inOrg<{ toStatus: string; actorType: string; actorId: string | null }[]>((tx) =>
      tx.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, result.orderId)),
    );
    expect(history.map((h) => [h.toStatus, h.actorType])).toEqual([
      ["pending_confirmation", "staff"],
      ["confirmed", "staff"],
    ]);
  });

  it("joins the guests' own session, so it is on the same bill", async () => {
    const table = await newTable("Shared");
    const qr = await getTableQr(A.ownerCtx, table.id);
    const ctx = {
      organizationId: A.orgId,
      branchId: A.branchId,
      tableId: table.id,
      test: false,
      token: qr.url.split("/t/")[1] as string,
    };
    const guestKey = key();
    const guest = await placeOrder(
      ctx,
      null,
      guestKey,
      { cart: { lines: lines(1) }, customer: { name: "Asha", phone: "98765 43210" } },
    );
    expect(participantTokenFor(guestKey, table.id)).toBeTruthy();
    const staff = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "dine_in", tableId: table.id }));
    const rows = await inOrg<(typeof orders.$inferSelect)[]>((tx) =>
      tx.select().from(orders).where(eq(orders.tableId, table.id)),
    );
    expect(new Set(rows.map((r) => r.tableSessionId)).size).toBe(1);
    expect(rows.map((r) => r.id).sort()).toEqual([guest.order.id, staff.orderId].sort());
  });

  it("waits for ordering to be unlocked once the bill was asked for", async () => {
    const table = await newTable("Billed");
    const qr = await getTableQr(A.ownerCtx, table.id);
    const ctx = {
      organizationId: A.orgId,
      branchId: A.branchId,
      tableId: table.id,
      test: false,
      token: qr.url.split("/t/")[1] as string,
    };
    const guestKey = key();
    await placeOrder(ctx, null, guestKey, {
      cart: { lines: lines(1) },
      customer: { name: "Asha", phone: "98765 43210" },
    });
    await requestBill(ctx, participantTokenFor(guestKey, table.id));
    const tablesNow = await listOrderableTables(A.ownerCtx, A.branchId);
    expect(tablesNow.find((x) => x.id === table.id)).toMatchObject({ occupied: true, billRequested: true });
    await expectApp(
      placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "dine_in", tableId: table.id })),
      "rule_violation",
    );
  });

  it("needs a table that exists and is switched on", async () => {
    await expectApp(placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "dine_in" })), "validation_failed");
    await expectApp(
      placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "dine_in", tableId: randomUUID() })),
      "not_found",
    );
  });
});

describe("walk-up and takeaway orders", () => {
  it("each get a session of their own and never share a bill", async () => {
    const one = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "walk_up", guestName: "Ravi" }));
    const two = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "walk_up" }));
    const three = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "takeaway" }));
    expect([one.placeLabel, two.placeLabel, three.placeLabel]).toEqual(["Walk-up", "Walk-up", "Takeaway"]);
    const rows = await inOrg<(typeof orders.$inferSelect)[]>((tx) =>
      tx.select().from(orders),
    );
    const sessionOf = (id: string) => rows.find((r) => r.id === id)!.tableSessionId;
    expect(new Set([sessionOf(one.orderId), sessionOf(two.orderId), sessionOf(three.orderId)]).size).toBe(3);
    const sessions = await inOrg<(typeof tableSessions.$inferSelect)[]>((tx) =>
      tx.select().from(tableSessions).where(eq(tableSessions.solo, true)),
    );
    expect(sessions.length).toBeGreaterThanOrEqual(3);
  });

  it("use a hidden service point that never shows as a table", async () => {
    await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "takeaway" }));
    const hidden = await inOrg<{ kind: string }[]>((tx) =>
      tx.select({ kind: tables.kind }).from(tables).where(and(eq(tables.branchId, A.branchId), eq(tables.kind, "takeaway"))),
    );
    expect(hidden).toHaveLength(1);
    expect((await listTables(A.ownerCtx, A.branchId)).map((t) => t.label)).not.toContain("Takeaway");
    expect((await listOrderableTables(A.ownerCtx, A.branchId)).map((t) => t.label)).not.toContain("Takeaway");
  });

  it("show on the live board with their number and the guest's name", async () => {
    const placed = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "takeaway", guestName: "Meena" }));
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const card = board.find((b) => b.kind === "takeaway" && b.guestName === "Meena");
    expect(card).toMatchObject({ status: "ordering", openOrderCount: 1, totalPaise: placed.totalPaise });
    // A walk-up or takeaway guest is known by their small token (counter-service.md D4).
    expect(placed.tokenNumber).toBeGreaterThanOrEqual(1);
    expect(card?.tableLabel).toBe(`Takeaway token ${placed.tokenNumber}`);
    expect(board.filter((b) => b.kind === "table").every((b) => b.seats > 0)).toBe(true);
  });

  it("record an optional name and number, and nothing when none was given", async () => {
    const withPhone = await placeStaffOrder(
      A.ownerCtx,
      key(),
      order({ serviceType: "walk_up", guestName: "Kabir", guestPhone: "98765 43210" }),
    );
    const without = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "walk_up" }));
    const people = await inOrg<(typeof sessionParticipants.$inferSelect)[]>((tx) =>
      tx.select().from(sessionParticipants),
    );
    const idOf = async (orderId: string) =>
      (await inOrg<(typeof orders.$inferSelect)[]>((tx) => tx.select().from(orders).where(eq(orders.id, orderId))))[0]!
        .participantId;
    const withPhoneRow = people.find((p) => p.displayName === "Kabir")!;
    expect(withPhoneRow.phoneEncrypted.startsWith("v1.")).toBe(true);
    expect(withPhoneRow.phoneEncrypted).not.toContain("9876543210");
    expect(await idOf(withPhone.orderId)).toBe(withPhoneRow.id);
    const withoutId = await idOf(without.orderId);
    const staffRow = people.find((p) => p.id === withoutId)!;
    expect(staffRow).toMatchObject({ displayName: "Staff order", phoneEncrypted: "", phoneHash: "none" });
  });

  it("refuse a number that is not a mobile number", async () => {
    await expectApp(
      placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "walk_up", guestPhone: "12345" })),
      "validation_failed",
    );
  });
});

describe("retries and dishes that are not available", () => {
  it("a retry with the same key returns the same order, and a changed order with it is refused", async () => {
    const k = key();
    const first = await placeStaffOrder(A.ownerCtx, k, order({ serviceType: "takeaway" }));
    const again = await placeStaffOrder(A.ownerCtx, k, order({ serviceType: "takeaway" }));
    expect(again.orderId).toBe(first.orderId);
    const count = await inOrg<{ id: string }[]>((tx) => tx.select({ id: orders.id }).from(orders).where(eq(orders.id, first.orderId)));
    expect(count).toHaveLength(1);
    await expectApp(
      placeStaffOrder(A.ownerCtx, k, order({ serviceType: "takeaway", cart: { lines: lines(5) } })),
      "idempotency_mismatch",
    );
  });

  it("does not trust a price, and refuses a dish that is not on the menu", async () => {
    await expectApp(
      placeStaffOrder(
        A.ownerCtx,
        key(),
        order({
          serviceType: "takeaway",
          cart: { lines: [{ itemId: randomUUID(), variantId: randomUUID(), quantity: 1 }] },
        }),
      ),
      "rule_violation",
    );
  });

  it("is not stopped by phone ordering being switched off", async () => {
    // Staff are serving the person in front of them. Only dish schedules and sold-out dishes apply.
    const off = {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: false,
      staleSessionAlertHours: 4,
    };
    await saveOrderingSettings(A.ownerCtx, A.branchId, off);
    try {
      const result = await placeStaffOrder(A.ownerCtx, key(), order({ serviceType: "walk_up" }));
      expect(result.totalPaise).toBe(64000);
    } finally {
      await saveOrderingSettings(A.ownerCtx, A.branchId, { ...off, orderingEnabled: true });
    }
  });
});
