import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { hashToken } from "@/lib/crypto";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import {
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  getBuilderMenu,
  setCategoryStatus,
  setItemStatus,
  setSchedule,
  setSoldOut,
  type ItemView,
} from "@/modules/menu";
import {
  alertStaleSessions,
  confirmOrder,
  getPhoneVerifier,
  getSessionTracking,
  placeOrder,
  participantTokenFor,
  type TableContext,
} from "@/modules/orders";
import { bills } from "@/modules/billing/schema";
import { preparationTickets } from "@/modules/orders/schema";
import { saveHours, saveOrderingSettings } from "@/modules/outlets";
import { createTable, getTableQr, resolveQrToken, rotateQr, updateTable } from "@/modules/tables";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import {
  orderLines,
  orderStatusHistory,
  orders,
  outboxEvents,
  qrCredentials,
  sessionParticipants,
  tableSessions,
} from "../support/tables";

const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;
let tikka: ItemView;
let dal: ItemView;
let dipsGroupId: string;
let mintId: string;
let tableCounter = 0;

const key = () => `test-${randomUUID()}`;
const customer = (name = "Asha", phone = "98765 43210") => ({ name, phone });
const line = (extra: Record<string, unknown> = {}) => ({
  itemId: tikka.id,
  variantId: tikka.variants[1]!.id,
  quantity: 2,
  ...extra,
});

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return e as AppError;
  }
  throw new Error(`expected AppError ${code}`);
}

async function newTable(
  tenant: Tenant,
  label?: string,
  test = false,
): Promise<TableContext & { token: string }> {
  tableCounter += 1;
  const table = await createTable(tenant.ownerCtx, tenant.branchId, {
    label: label ?? `T${tableCounter}`,
    seats: 4,
  });
  const qr = await getTableQr(tenant.ownerCtx, table.id);
  return {
    organizationId: tenant.orgId,
    branchId: tenant.branchId,
    tableId: table.id,
    test,
    token: qr.url.split("/t/")[1] as string,
  };
}

const inOrg = <T>(tenant: Tenant, fn: Parameters<typeof withScope>[1]) =>
  withScope({ orgId: tenant.orgId, branchIds: "*" }, fn) as Promise<T>;

beforeAll(async () => {
  harness.db();
  A = await makeTenant("orders-a");
  B = await makeTenant("orders-b");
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
  dal = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Dal Makhani",
    dietaryMark: "veg",
    taxRateName: "No tax",
    variants: [{ name: "Regular", pricePaise: 26000 }],
  });
  const dips = await createGroup(A.ownerCtx, {
    name: "Dips",
    minSelect: 0,
    maxSelect: 2,
    modifiers: [{ name: "Mint", priceDeltaPaise: 1000 }],
  });
  dipsGroupId = dips.id;
  mintId = dips.modifiers[0]!.id;
  await attachGroup(A.ownerCtx, tikka.id, dips.id);
  await setItemStatus(A.ownerCtx, tikka.id, "published");
  await setItemStatus(A.ownerCtx, dal.id, "published");
  tikka = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === tikka.id)!;
}, 240_000);

describe("scanning a table code (Tech_4.4.1)", () => {
  it("finds the table for a live code and nothing for anything else", async () => {
    const t = await newTable(A, "Scan 1");
    expect(await resolveQrToken(t.token)).toMatchObject({
      organizationId: A.orgId,
      branchId: A.branchId,
      tableId: t.tableId,
      label: "Scan 1",
    });
    for (const bad of [
      "",
      "short",
      "x".repeat(22),
      "not a token!!!!!!!!!!!!",
      "../../etc/passwd",
      "A".repeat(200),
    ]) {
      expect(await resolveQrToken(bad)).toBeNull();
    }
  });

  it("answers the same for a revoked code and a disabled table, so nobody can probe", async () => {
    const t = await newTable(A, "Scan 2");
    await rotateQr(A.ownerCtx, t.tableId);
    expect(await resolveQrToken(t.token)).toBeNull();
    const fresh = await getTableQr(A.ownerCtx, t.tableId);
    const newToken = fresh.url.split("/t/")[1] as string;
    expect(await resolveQrToken(newToken)).not.toBeNull();
    await updateTable(A.ownerCtx, t.tableId, {
      label: "Scan 2",
      seats: 4,
      areaId: null,
      status: "disabled",
    });
    expect(await resolveQrToken(newToken)).toBeNull();
  });

  it("lets the database show exactly the one credential a scan presents", async () => {
    const x = await newTable(A, "Scan RLS 1");
    await newTable(A, "Scan RLS 2");
    await newTable(B, "Scan RLS 3");
    const seen = await withScope({ qrTokenHash: hashToken(x.token) }, (tx) =>
      tx.select({ tableId: qrCredentials.tableId }).from(qrCredentials),
    );
    expect(seen).toEqual([{ tableId: x.tableId }]);
    // Without a token, or with a made-up one, no credential is visible at all.
    expect(
      await withScope({}, (tx) => tx.select({ id: qrCredentials.id }).from(qrCredentials)),
    ).toEqual([]);
    expect(
      await withScope({ qrTokenHash: hashToken("made-up-token-made-up") }, (tx) =>
        tx.select({ id: qrCredentials.id }).from(qrCredentials),
      ),
    ).toEqual([]);
  });

  it("only ever finds the restaurant the code belongs to", async () => {
    const a = await newTable(A, "Scan 3");
    const b = await newTable(B, "Scan 3");
    expect((await resolveQrToken(a.token))?.organizationId).toBe(A.orgId);
    expect((await resolveQrToken(b.token))?.organizationId).toBe(B.orgId);
  });
});

describe("placing the first order (Tech_4.7.2)", () => {
  it("asks for a name and number first, and says what is wrong with them", async () => {
    const t = await newTable(A);
    const e = await expectApp(
      placeOrder(t, null, key(), { cart: { lines: [line()] } }),
      "validation_failed",
      /name and mobile number/,
    );
    expect(e.details?.["reason"]).toBe("customer_required");
    const bad = await expectApp(
      placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer("A", "12345") }),
      "validation_failed",
    );
    expect(Object.keys(bad.fields ?? {}).sort()).toEqual(["name", "phone"]);
    expect(bad.fields?.["phone"]?.[0]).toBe("Enter a 10-digit mobile number.");
    const sessions = await inOrg<{ id: string }[]>(A, (tx) =>
      tx
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    expect(sessions).toHaveLength(0); // a refused order creates nothing, not even a session
  });

  it("creates the order, its lines as they were, the session and the participant", async () => {
    const t = await newTable(A);
    const k = key();
    const result = await placeOrder(t, null, k, {
      cart: { lines: [line({ modifierIds: [mintId], note: "  less spicy " })] },
      customer: customer("Asha Rao", "+91 98765-43210"),
    });
    expect(result.newParticipant).toBe(true);
    expect(result.order).toMatchObject({
      orderNumber: 1,
      status: "pending_confirmation",
      confirmationRequired: true,
      subtotalPaise: 66000,
      taxPaise: 0,
      totalPaise: 66000,
      pricesIncludeTax: false,
      isTest: false,
      placedBy: { name: "Asha Rao", mine: true },
    });
    expect(result.order.lines[0]).toMatchObject({
      itemName: "Paneer Tikka",
      variantName: "Full",
      quantity: 2,
      note: "less spicy",
      lineAmountPaise: 66000,
    });
    expect(result.order.lines[0]?.modifiers).toEqual([{ name: "Mint", pricePaise: 1000 }]);

    const stored = await inOrg<(typeof orderLines.$inferSelect)[]>(A, (tx) =>
      tx.select().from(orderLines).where(eq(orderLines.orderId, result.order.id)),
    );
    expect(stored[0]).toMatchObject({
      itemId: tikka.id,
      unitPricePaise: 32000,
      unitTotalPaise: 33000,
      stationKey: "kitchen",
      taxIncluded: false,
    });

    const history = await inOrg<(typeof orderStatusHistory.$inferSelect)[]>(A, (tx) =>
      tx.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, result.order.id)),
    );
    expect(history.map((h) => [h.fromStatus, h.toStatus, h.actorType])).toEqual([
      [null, "pending_confirmation", "customer"],
    ]);

    const events = await inOrg<{ type: string }[]>(A, (tx) =>
      tx
        .select({ type: outboxEvents.type })
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, result.order.id)),
    );
    expect(events.map((e) => e.type)).toEqual(["order.created"]);
  });

  it("stores the phone encrypted and never shows it back", async () => {
    const t = await newTable(A);
    await placeOrder(t, null, key(), {
      cart: { lines: [line()] },
      customer: customer("Ravi", "9123456780"),
    });
    const [row] = await inOrg<(typeof sessionParticipants.$inferSelect)[]>(A, (tx) =>
      tx
        .select()
        .from(sessionParticipants)
        .innerJoin(tableSessions, eq(tableSessions.id, sessionParticipants.tableSessionId))
        .where(eq(tableSessions.tableId, t.tableId))
        .then((r) => r.map((x) => x.session_participants)),
    );
    expect(row?.phoneEncrypted).not.toContain("9123456780");
    expect(row?.phoneEncrypted.startsWith("v1.")).toBe(true);
    expect(row?.phoneHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.phoneVerified).toBe(false);
    expect(row?.verificationMethod).toBeNull();
    const tracking = await getSessionTracking(t, participantTokenFor("unknown", t.tableId));
    expect(JSON.stringify(tracking)).not.toContain("9123456780");
  });

  it("never sends or needs a verification code", () => {
    const verifier = getPhoneVerifier();
    expect(verifier.name).toBe("none");
    expect(verifier.required).toBe(false);
  });
});

describe("a table with several people (Tech_4.6)", () => {
  it("puts two phones in one session with one set of numbers", async () => {
    const t = await newTable(A);
    const k1 = key();
    const first = await placeOrder(t, null, k1, {
      cart: { lines: [line()] },
      customer: customer("Asha"),
    });
    const token1 = participantTokenFor(k1, t.tableId);
    // The same person orders again with no details.
    const again = await placeOrder(t, token1, key(), {
      cart: { lines: [{ itemId: dal.id, variantId: dal.variants[0]!.id, quantity: 1 }] },
    });
    expect(again.newParticipant).toBe(false);
    expect(again.order.orderNumber).toBe(first.order.orderNumber + 1);
    // A second phone joins the same session.
    const k2 = key();
    const second = await placeOrder(t, null, k2, {
      cart: { lines: [line({ quantity: 1 })] },
      customer: customer("Ravi", "9123456780"),
    });
    expect(second.newParticipant).toBe(true);
    const sessions = await inOrg<{ id: string }[]>(A, (tx) =>
      tx
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    expect(sessions).toHaveLength(1);
    const all = await inOrg<{ session: string }[]>(A, (tx) =>
      tx
        .select({ session: orders.tableSessionId })
        .from(orders)
        .where(eq(orders.tableId, t.tableId)),
    );
    expect(all).toHaveLength(3);
    expect(new Set(all.map((o) => o.session)).size).toBe(1);

    const tracking = await getSessionTracking(t, participantTokenFor(k2, t.tableId));
    expect(tracking.state).toBe("open");
    expect(tracking.peopleOrdering).toBe(2);
    expect(tracking.orders).toHaveLength(3);
    expect(tracking.orders.map((o) => [o.placedBy.name, o.placedBy.mine]).sort()).toEqual([
      ["Asha", false],
      ["Asha", false],
      ["Ravi", true],
    ]);
  });

  it("opens exactly one session when two phones order at the same moment", async () => {
    const t = await newTable(A);
    const results = await Promise.all([
      placeOrder(t, null, key(), {
        cart: { lines: [line()] },
        customer: customer("One", "9000000001"),
      }),
      placeOrder(t, null, key(), {
        cart: { lines: [line()] },
        customer: customer("Two", "9000000002"),
      }),
      placeOrder(t, null, key(), {
        cart: { lines: [line()] },
        customer: customer("Three", "9000000003"),
      }),
    ]);
    const sessions = await inOrg<{ id: string }[]>(A, (tx) =>
      tx
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    expect(sessions).toHaveLength(1);
    expect(results.map((r) => r.order.orderNumber).sort()).toHaveLength(3);
    expect(new Set(results.map((r) => r.order.orderNumber)).size).toBe(3);
  });

  it("refuses a second live session at the database level", async () => {
    const t = await newTable(A);
    await placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() });
    await expect(
      inOrg(A, (tx) =>
        tx
          .insert(tableSessions)
          .values({ organizationId: A.orgId, branchId: A.branchId, tableId: t.tableId }),
      ),
    ).rejects.toThrow();
  });

  it("pauses ordering once the bill is requested, then reopens", async () => {
    const t = await newTable(A);
    const k = key();
    await placeOrder(t, null, k, { cart: { lines: [line()] }, customer: customer() });
    const token = participantTokenFor(k, t.tableId);
    await inOrg(A, (tx) =>
      tx
        .update(tableSessions)
        .set({ status: "bill_requested" })
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    const paused = await expectApp(
      placeOrder(t, token, key(), { cart: { lines: [line()] } }),
      "rule_violation",
      /bill has been requested/,
    );
    expect(paused.details?.["reason"]).toBe("bill_requested");
    await expectApp(
      placeOrder(t, null, key(), {
        cart: { lines: [line()] },
        customer: customer("New", "9111111111"),
      }),
      "rule_violation",
      /bill has been requested/,
    );
    await inOrg(A, (tx) =>
      tx.update(tableSessions).set({ status: "open" }).where(eq(tableSessions.tableId, t.tableId)),
    );
    await placeOrder(t, token, key(), { cart: { lines: [line()] } });
  });

  it("starts a fresh session after the old one closes, and the old token stops working", async () => {
    const t = await newTable(A);
    const k = key();
    await placeOrder(t, null, k, { cart: { lines: [line()] }, customer: customer() });
    const token = participantTokenFor(k, t.tableId);
    await inOrg(A, (tx) =>
      tx
        .update(tableSessions)
        .set({ status: "closed", closeReason: "paid", closedAt: new Date() })
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    // The old token no longer orders: details are needed again, and a new session opens.
    await expectApp(
      placeOrder(t, token, key(), { cart: { lines: [line()] } }),
      "validation_failed",
      /name and mobile number/,
    );
    const nextKey = key();
    const next = await placeOrder(t, null, nextKey, {
      cart: { lines: [line()] },
      customer: customer("Next", "9222222222"),
    });
    expect(next.newParticipant).toBe(true);
    const sessions = await inOrg<{ status: string }[]>(A, (tx) =>
      tx
        .select({ status: tableSessions.status })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    expect(sessions.map((s) => s.status).sort()).toEqual(["closed", "open"]);
    // The closed session is still there for its guests to look at.
    const old = await getSessionTracking(t, token);
    expect(old.state).toBe("closed");
    // Without a paid bill there is no receipt to offer.
    expect(old.receiptPath).toBeNull();
    // The new session is the guest's table now: it is live and holds only the new order.
    const fresh = await getSessionTracking(t, participantTokenFor(nextKey, t.tableId));
    expect(fresh.state).toBe("open");
    expect(fresh.orders).toHaveLength(1);
    expect(fresh.receiptPath).toBeNull();
  });

  it("offers the receipt of a paid bill on the settled table, and only there", async () => {
    const t = await newTable(A);
    const k = key();
    await placeOrder(t, null, k, { cart: { lines: [line()] }, customer: customer() });
    const token = participantTokenFor(k, t.tableId);
    const sessionId = await inOrg<string>(A, async (tx) => {
      const [session] = await tx
        .update(tableSessions)
        .set({ status: "closed", closeReason: "paid", closedAt: new Date() })
        .where(eq(tableSessions.tableId, t.tableId))
        .returning({ id: tableSessions.id });
      return session!.id;
    });
    await inOrg(A, (tx) =>
      tx.insert(bills).values({
        organizationId: t.organizationId,
        branchId: t.branchId,
        tableSessionId: sessionId,
        status: "paid",
      }),
    );
    const settled = await getSessionTracking(t, token);
    expect(settled.state).toBe("closed");
    expect(settled.receiptPath).toMatch(/^\/r\/.+/);
    // Another table cannot read this receipt link through the same token.
    const other = await newTable(A);
    expect((await getSessionTracking(other, token)).receiptPath).toBeNull();
  });

  it("refuses a disabled table", async () => {
    const t = await newTable(A);
    await updateTable(A.ownerCtx, t.tableId, {
      label: "Off",
      seats: 4,
      areaId: null,
      status: "disabled",
    });
    await expectApp(
      placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() }),
      "rule_violation",
      /not taking orders/,
    );
  });
});

describe("repeat-safe orders (Tech_4.7.4)", () => {
  it("returns the same order for the same request, and never a second one", async () => {
    const t = await newTable(A);
    const k = key();
    const body = { cart: { lines: [line()] }, customer: customer("Asha") };
    const first = await placeOrder(t, null, k, body);
    const replay = await placeOrder(t, null, k, body);
    expect(replay.order.id).toBe(first.order.id);
    expect(replay.newParticipant).toBe(true); // the caller sets the same cookie again
    const count = await inOrg<{ id: string }[]>(A, (tx) =>
      tx.select({ id: orders.id }).from(orders).where(eq(orders.tableId, t.tableId)),
    );
    expect(count).toHaveLength(1);
  });

  it("makes one order when the same request arrives at the same moment", async () => {
    const t = await newTable(A);
    const k = key();
    const body = { cart: { lines: [line()] }, customer: customer("Asha") };
    const settled = await Promise.allSettled([
      placeOrder(t, null, k, body),
      placeOrder(t, null, k, body),
      placeOrder(t, null, k, body),
    ]);
    const ok = settled.filter((s) => s.status === "fulfilled");
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const ids = new Set(
      ok.map(
        (s) => (s as PromiseFulfilledResult<Awaited<ReturnType<typeof placeOrder>>>).value.order.id,
      ),
    );
    expect(ids.size).toBe(1);
    const count = await inOrg<{ id: string }[]>(A, (tx) =>
      tx.select({ id: orders.id }).from(orders).where(eq(orders.tableId, t.tableId)),
    );
    expect(count).toHaveLength(1);
  });

  it("rejects the same key used for a different order", async () => {
    const t = await newTable(A);
    const k = key();
    await placeOrder(t, null, k, { cart: { lines: [line()] }, customer: customer() });
    await expectApp(
      placeOrder(t, null, k, { cart: { lines: [line({ quantity: 5 })] }, customer: customer() }),
      "idempotency_mismatch",
    );
  });

  it("lets a failed order be corrected and sent again with the same key", async () => {
    const t = await newTable(A);
    const k = key();
    await expectApp(
      placeOrder(t, null, k, {
        cart: { lines: [line({ itemId: "00000000-0000-7000-8000-000000000000" })] },
        customer: customer(),
      }),
      "rule_violation",
    );
    // The failed attempt left nothing behind, not even the key, so the fixed order goes through.
    const fixed = await placeOrder(t, null, k, { cart: { lines: [line()] }, customer: customer() });
    expect(fixed.order.orderNumber).toBeGreaterThan(0);
  });
});

describe("the server decides the price (HLD_3.6.1)", () => {
  it("returns an error, never the tampered total", async () => {
    const t = await newTable(A);
    const e = await expectApp(
      placeOrder(t, null, key(), {
        cart: { lines: [line({ expectedUnitPaise: 100 })] },
        customer: customer(),
      }),
      "rule_violation",
    );
    const issues = e.details?.["issues"] as { code: string }[];
    expect(issues.map((i) => i.code)).toEqual(["price_changed"]);
    const made = await inOrg<{ id: string }[]>(A, (tx) =>
      tx.select({ id: orders.id }).from(orders).where(eq(orders.tableId, t.tableId)),
    );
    expect(made).toHaveLength(0);
  });

  it("explains what is wrong with each line", async () => {
    const t = await newTable(A);
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: dal.id }, true);
    const e = await expectApp(
      placeOrder(t, null, key(), {
        cart: {
          lines: [
            line(),
            { itemId: dal.id, variantId: dal.variants[0]!.id, quantity: 1 },
            line({ quantity: 0 }),
            { itemId: "nope", variantId: "nope", quantity: 1 },
          ],
        },
        customer: customer(),
      }),
      "rule_violation",
    );
    const issues = e.details?.["issues"] as { code: string; lineIndex?: number; message: string }[];
    expect(issues.map((i) => [i.lineIndex, i.code])).toEqual([
      [1, "item_sold_out"],
      [2, "invalid_quantity"],
      [3, "item_unknown"],
    ]);
    expect(issues[0]?.message).toBe("Dal Makhani is sold out.");
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: dal.id }, false);
  });

  it("never prices another restaurant's dishes", async () => {
    const tb = await newTable(B);
    const e = await expectApp(
      placeOrder(tb, null, key(), { cart: { lines: [line()] }, customer: customer() }),
      "rule_violation",
    );
    expect((e.details?.["issues"] as { code: string }[])[0]?.code).toBe("item_unknown");
  });

  it("enforces required extras and serving times on the server", async () => {
    const t = await newTable(A);
    await setSchedule(A.ownerCtx, { itemId: dal.id }, [
      { days: [1, 2, 3, 4, 5, 6, 7], startMinute: 0, endMinute: 1 },
    ]);
    const e = await expectApp(
      placeOrder(t, null, key(), {
        cart: { lines: [{ itemId: dal.id, variantId: dal.variants[0]!.id, quantity: 1 }] },
        customer: customer(),
      }),
      "rule_violation",
    );
    expect((e.details?.["issues"] as { code: string }[])[0]?.code).toBe("item_outside_hours");
    await setSchedule(A.ownerCtx, { itemId: dal.id }, []);
    const over = await expectApp(
      placeOrder(t, null, key(), {
        cart: { lines: [line({ modifierIds: [mintId, mintId] })] },
        customer: customer(),
      }),
      "rule_violation",
    );
    expect((over.details?.["issues"] as { code: string }[])[0]?.code).toBe("extra_duplicate");
    expect(dipsGroupId).toBeTruthy();
  });
});

describe("the outlet's settings at the time of the order (Tech_5.1.3)", () => {
  it("starts the order confirmed when confirmation is off, and remembers the setting", async () => {
    const t = await newTable(A);
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: false,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    const k1 = key();
    // Nothing proves a guest ordering by QR is at the restaurant (#37), so the first order at a table waits for staff even now.
    const first = await placeOrder(t, null, k1, { cart: { lines: [line()] }, customer: customer() });
    expect(first.order).toMatchObject({ status: "pending_confirmation", confirmationRequired: true });
    await confirmOrder(A.ownerCtx, first.order.id);
    // Once staff have confirmed an order at the table, later orders from it go straight through.
    const token = participantTokenFor(k1, t.tableId);
    const auto = await placeOrder(t, token, key(), { cart: { lines: [line()] } });
    expect(auto.order).toMatchObject({ status: "confirmed", confirmationRequired: false });
    const history = await inOrg<(typeof orderStatusHistory.$inferSelect)[]>(A, (tx) =>
      tx.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, auto.order.id)),
    );
    expect(history.map((h) => [h.toStatus, h.actorType, h.actorId])).toEqual([
      ["pending_confirmation", "customer", expect.any(String)],
      ["confirmed", "system", "auto_accept"],
    ]);
    const events = await inOrg<{ type: string }[]>(A, (tx) =>
      tx
        .select({ type: outboxEvents.type })
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, auto.order.id)),
    );
    expect(events.map((e) => e.type).sort()).toEqual(["order.confirmed", "order.created"]);
    // Turning confirmation back on changes later orders only.
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    const later = await placeOrder(t, token, key(), { cart: { lines: [line()] } });
    expect(later.order).toMatchObject({
      status: "pending_confirmation",
      confirmationRequired: true,
    });
    const tracking = await getSessionTracking(t, token);
    expect(tracking.orders.find((o) => o.id === auto.order.id)).toMatchObject({
      status: "confirmed",
      confirmationRequired: false,
    });
  });

  it("holds the first order at a table for staff even with automatic confirmation, and a second guest cannot skip it (#37)", async () => {
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: false,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    const t = await newTable(A);
    const first = await placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() });
    expect(first.order.status).toBe("pending_confirmation");
    // Someone else with a photo of the QR is held too while nobody on staff has confirmed anything at this table.
    const other = await placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() });
    expect(other.order.status).toBe("pending_confirmation");
    // Neither is in the kitchen: a waiting order never counts as a staff confirmation.
    const kitchen = await inOrg<{ id: string }[]>(A, (tx) =>
      tx.select({ id: preparationTickets.id }).from(preparationTickets).where(inArray(preparationTickets.orderId, [first.order.id, other.order.id])),
    );
    expect(kitchen).toHaveLength(0);
  });

  it("confirms the orders still waiting, and sends them to the kitchen, when confirmation is turned off", async () => {
    const settings = (orderConfirmationRequired: boolean) => ({
      orderConfirmationRequired,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    await saveOrderingSettings(A.ownerCtx, A.branchId, settings(true));
    const t = await newTable(A);
    const waiting = await placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() });
    expect(waiting.order.status).toBe("pending_confirmation");

    const off = await saveOrderingSettings(A.ownerCtx, A.branchId, settings(false));
    expect(off.confirmedOrders).toBeGreaterThanOrEqual(1);

    const [row] = await inOrg<{ status: string }[]>(A, (tx) =>
      tx.select({ status: orders.status }).from(orders).where(eq(orders.id, waiting.order.id)),
    );
    expect(row?.status).toBe("confirmed");
    const tickets = await inOrg<{ id: string }[]>(A, (tx) =>
      tx.select({ id: preparationTickets.id }).from(preparationTickets).where(eq(preparationTickets.orderId, waiting.order.id)),
    );
    expect(tickets.length).toBeGreaterThan(0);
    const history = await inOrg<{ toStatus: string; actorType: string }[]>(A, (tx) =>
      tx
        .select({ toStatus: orderStatusHistory.toStatus, actorType: orderStatusHistory.actorType })
        .from(orderStatusHistory)
        .where(eq(orderStatusHistory.orderId, waiting.order.id)),
    );
    expect(history.map((h) => h.toStatus)).toContain("confirmed");

    // Nothing is left to confirm, so turning it off again confirms nothing.
    await saveOrderingSettings(A.ownerCtx, A.branchId, settings(true));
    const again = await saveOrderingSettings(A.ownerCtx, A.branchId, settings(false));
    expect(again.confirmedOrders).toBe(0);
  });

  it("refuses orders when ordering is off or the outlet is closed", async () => {
    const t = await newTable(A);
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: false,
      staleSessionAlertHours: 4,
    });
    const off = await expectApp(
      placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() }),
      "rule_violation",
    );
    expect((off.details?.["issues"] as { code: string }[]).map((i) => i.code)).toContain(
      "ordering_off",
    );
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    // Hours that never include this moment: one minute window on every day at 03:00 to 03:01 local time.
    await saveHours(
      A.ownerCtx,
      A.branchId,
      [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt: "03:00", closesAt: "03:01" })),
    );
    const closed = await expectApp(
      placeOrder(t, null, key(), { cart: { lines: [line()] }, customer: customer() }),
      "rule_violation",
    );
    expect((closed.details?.["issues"] as { code: string }[]).map((i) => i.code)).toContain(
      "outlet_closed",
    );
    await saveHours(A.ownerCtx, A.branchId, []);
  });
});

describe("order numbers (Tech_4.7.3)", () => {
  it("count up per outlet and day, with no gaps or repeats under load", async () => {
    const t = await newTable(A);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        placeOrder(t, null, key(), {
          cart: { lines: [line({ quantity: 1 })] },
          customer: customer(`Guest ${i}`, `90000000${10 + i}`),
        }),
      ),
    );
    const numbers = results.map((r) => r.order.orderNumber).sort((a, b) => a - b);
    expect(new Set(numbers).size).toBe(6);
    const [min] = numbers;
    expect(numbers).toEqual(Array.from({ length: 6 }, (_, i) => (min as number) + i));
  });
});

describe("test orders (Tech_4.7.6)", () => {
  it("are marked, kept apart from guests, and cleared when a real guest arrives", async () => {
    const t = await newTable(A, "Test table");
    const test = await placeOrder({ ...t, test: true }, null, key(), {
      cart: { lines: [line()] },
      customer: customer("Owner", "9444444444"),
    });
    expect(test.order.isTest).toBe(true);
    const sessions = await inOrg<{ isTest: boolean; status: string }[]>(A, (tx) =>
      tx
        .select({ isTest: tableSessions.isTest, status: tableSessions.status })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    expect(sessions).toEqual([{ isTest: true, status: "open" }]);
    // A real guest does not join the test session.
    const real = await placeOrder(t, null, key(), {
      cart: { lines: [line()] },
      customer: customer("Real", "9555555555"),
    });
    expect(real.order.isTest).toBe(false);
    const after = await inOrg<{ isTest: boolean; status: string }[]>(A, (tx) =>
      tx
        .select({ isTest: tableSessions.isTest, status: tableSessions.status })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, t.tableId)),
    );
    expect(after.map((s) => `${s.isTest ? "test" : "real"}:${s.status}`).sort()).toEqual([
      "real:open",
      "test:closed",
    ]);
    // And a test order never joins real guests.
    await expectApp(
      placeOrder({ ...t, test: true }, null, key(), {
        cart: { lines: [line()] },
        customer: customer("Owner", "9444444444"),
      }),
      "rule_violation",
      /guests right now/,
    );
  });
});

describe("tracking (Tech_4.8.1)", () => {
  it("shows nothing without a token and nothing across tables or restaurants", async () => {
    const t1 = await newTable(A);
    const t2 = await newTable(A);
    const tb = await newTable(B);
    const k = key();
    await placeOrder(t1, null, k, { cart: { lines: [line()] }, customer: customer() });
    const token = participantTokenFor(k, t1.tableId);
    expect((await getSessionTracking(t1, null)).state).toBe("none");
    expect((await getSessionTracking(t1, "garbage")).state).toBe("none");
    expect((await getSessionTracking(t1, token)).orders).toHaveLength(1);
    // The same token at another table, or at another restaurant, finds nothing.
    expect((await getSessionTracking(t2, token)).state).toBe("none");
    expect((await getSessionTracking(tb, token)).state).toBe("none");
  });

  it("uses the words customers know", async () => {
    const t = await newTable(A);
    const k = key();
    const placed = await placeOrder(t, null, k, {
      cart: { lines: [line()] },
      customer: customer(),
    });
    const { customerStatusWord } = await import("@/modules/orders/client");
    expect(customerStatusWord(placed.order.status)).toBe("Waiting for the restaurant");
    expect(customerStatusWord("in_preparation")).toBe("In the kitchen");
  });
});

describe("participants of other tables stay apart", () => {
  it("does not let a token from one table order at another", async () => {
    const t1 = await newTable(A);
    const t2 = await newTable(A);
    const k = key();
    await placeOrder(t1, null, k, { cart: { lines: [line()] }, customer: customer() });
    const token = participantTokenFor(k, t1.tableId);
    // At table 2 the token is unknown: details are asked for again and a separate session opens.
    await expectApp(
      placeOrder(t2, token, key(), { cart: { lines: [line()] } }),
      "validation_failed",
      /name and mobile number/,
    );
    const rows = await inOrg<{ id: string }[]>(A, (tx) =>
      tx
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(inArray(tableSessions.tableId, [t1.tableId, t2.tableId])),
    );
    expect(rows).toHaveLength(1);
  });
});

describe("stale session alerts (Tech_4.6.4)", () => {
  const age = (tableId: string, hours: number) =>
    withScope({ system: true }, (tx) =>
      tx
        .update(tableSessions)
        .set({ openedAt: new Date(Date.now() - hours * 3_600_000) })
        .where(eq(tableSessions.tableId, tableId)),
    );

  it("alerts once for a session open past its outlet's limit, and never closes it", async () => {
    const old = await newTable(A, "Stale old");
    const recent = await newTable(A, "Stale recent");
    const test = await newTable(A, "Stale test");
    await placeOrder(old, null, key(), {
      cart: { lines: [line()] },
      customer: customer("Old", "9600000001"),
    });
    await placeOrder(recent, null, key(), {
      cart: { lines: [line()] },
      customer: customer("Recent", "9600000002"),
    });
    await placeOrder({ ...test, test: true }, null, key(), {
      cart: { lines: [line()] },
      customer: customer("Test", "9600000003"),
    });
    await age(old.tableId, 6);
    await age(recent.tableId, 2);
    await age(test.tableId, 9);

    const first = await alertStaleSessions();
    expect(first.alerted).toBeGreaterThanOrEqual(1);
    const events = await inOrg<{ type: string; payload: { tableId: string } }[]>(
      A,
      (tx) =>
        tx
          .select({ type: outboxEvents.type, payload: outboxEvents.payload })
          .from(outboxEvents)
          .where(eq(outboxEvents.type, "session.stale")) as never,
    );
    const tables = events.map((e) => e.payload.tableId);
    expect(tables).toContain(old.tableId);
    expect(tables).not.toContain(recent.tableId); // under the limit
    expect(tables).not.toContain(test.tableId); // test sessions never alert

    const again = await alertStaleSessions();
    expect(again.alerted).toBe(0);
    const sessions = await inOrg<{ status: string }[]>(A, (tx) =>
      tx
        .select({ status: tableSessions.status })
        .from(tableSessions)
        .where(eq(tableSessions.tableId, old.tableId)),
    );
    expect(sessions).toEqual([{ status: "open" }]);
  });
});
