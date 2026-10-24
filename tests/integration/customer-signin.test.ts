import { createHmac, randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/customer-auth/[...all]/route";
import { serverEnv } from "@/lib/env";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/id";
import { resetMemoryRateLimits } from "@/lib/ratelimit";
import {
  CUSTOMER_COOKIE_PREFIX,
  getCustomerAuth,
  getCustomerFromHeaders,
  getStaffSessionFromHeaders,
  startCustomerGoogleSignIn,
  type CustomerIdentity,
} from "@/modules/identity";
import {
  createCategory,
  createItem,
  getBuilderMenu,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import { decryptPhone, placeOrder, type TableContext } from "@/modules/orders";
import { createTable, getTableQr } from "@/modules/tables";
import { makeTenant, uniqueEmail, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import {
  customerAccounts,
  customerSessions,
  customerUsers,
  sessionParticipants,
} from "../support/tables";

// Test-only values. Read when the first Better Auth instance is built, so they are set before anything runs.
process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";

const harness = withTestDatabase();
let A: Tenant;
let item: ItemView;
let tableCounter = 0;

const ctx = (ip = "203.0.113.70") => ({ headers: new Headers({ "x-real-ip": ip }), ip });
const key = () => `test-${randomUUID()}`;
const cart = () => ({
  cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
});
const TABLE_RETURN = "/t/abcdefghijklmnop1234";

async function newTable(): Promise<TableContext> {
  tableCounter += 1;
  const table = await createTable(A.ownerCtx, A.branchId, { label: `G${tableCounter}`, seats: 4 });
  await getTableQr(A.ownerCtx, table.id);
  return { organizationId: A.orgId, branchId: A.branchId, tableId: table.id, test: false };
}

/** A customer as the Google callback leaves them: a verified account row. */
async function makeCustomer(name = "Asha Rao", email = uniqueEmail("diner")): Promise<CustomerIdentity> {
  const id = uuidv7();
  await harness.db().owner.db.insert(customerUsers).values({ id, name, email, emailVerified: true });
  return { id, name, email, phoneEncrypted: null };
}

async function reload(identity: CustomerIdentity): Promise<CustomerIdentity> {
  const [row] = await harness
    .db()
    .owner.db.select({ phoneEncrypted: customerUsers.phoneEncrypted })
    .from(customerUsers)
    .where(eq(customerUsers.id, identity.id));
  return { ...identity, phoneEncrypted: row?.phoneEncrypted ?? null };
}

async function expectApp(promise: Promise<unknown>, code: string, reason?: string) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (reason) expect((e as AppError).details?.["reason"]).toBe(reason);
    return e as AppError;
  }
  throw new Error(`expected AppError ${code}`);
}

beforeAll(async () => {
  harness.db();
  A = await makeTenant("cust-signin");
  const cat = await createCategory(A.ownerCtx, { name: "Starters" });
  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  const created = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "No tax",
    variants: [{ name: "Full", pricePaise: 32000 }],
  });
  await setItemStatus(A.ownerCtx, created.id, "published");
  item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === created.id)!;
}, 240_000);

beforeEach(() => {
  resetMemoryRateLimits();
});

describe("Continue with Google at a table (Tech_4.5.6)", () => {
  it("sends the browser to Google and back to the customer address", async () => {
    const { url } = await startCustomerGoogleSignIn(TABLE_RETURN, ctx());
    const google = new URL(url);
    expect(google.origin).toBe("https://accounts.google.com");
    expect(google.searchParams.get("redirect_uri")).toBe(
      `${serverEnv().APP_URL}/api/customer-auth/callback/google`,
    );
    expect(google.searchParams.get("prompt")).toBe("select_account");
    expect(google.searchParams.get("state")?.length).toBeGreaterThan(10);
  });

  it("only ever returns to a table menu", async () => {
    for (const next of ["/app", "//evil.example", "/t/short", "https://evil.example/t/abcdefghijklmnop1234", "/t/abcdefghijklmnop1234?x=1"]) {
      await expectApp(startCustomerGoogleSignIn(next, ctx()), "validation_failed");
    }
    await expect(startCustomerGoogleSignIn(`${TABLE_RETURN}?test=1`, ctx())).resolves.toHaveProperty("url");
  });

  it("limits how often one address can start it", async () => {
    for (let i = 0; i < 20; i++) await startCustomerGoogleSignIn(TABLE_RETURN, ctx("203.0.113.71"));
    await expectApp(startCustomerGoogleSignIn(TABLE_RETURN, ctx("203.0.113.71")), "rate_limited");
    await expect(startCustomerGoogleSignIn(TABLE_RETURN, ctx("203.0.113.72"))).resolves.toHaveProperty("url");
  });

  it("refuses a callback that did not start here, and creates nothing", async () => {
    const db = harness.db().owner.db;
    const total = async () => {
      const [u] = await db.select({ n: count() }).from(customerUsers);
      const [a] = await db.select({ n: count() }).from(customerAccounts);
      const [s] = await db.select({ n: count() }).from(customerSessions);
      return [u?.n, a?.n, s?.n];
    };
    const before = await total();
    const res = await GET(
      new Request(`${serverEnv().APP_URL}/api/customer-auth/callback/google?code=forged&state=forged`),
    );
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.getSetCookie().join(";")).not.toContain("session_token");
    await expect(total()).resolves.toEqual(before);
  });

  it("keeps every other Better Auth address closed", async () => {
    for (const path of [
      "/api/customer-auth/sign-in/social",
      "/api/customer-auth/sign-in/email",
      "/api/customer-auth/sign-up/email",
      "/api/customer-auth/callback/github",
      "/api/customer-auth/list-accounts",
      "/api/customer-auth/get-session",
    ]) {
      const res = await GET(new Request(`${serverEnv().APP_URL}${path}`));
      expect(res.status, path).toBe(404);
    }
  });

  it("is a separate realm from staff: a cookie from one is never read by the other", async () => {
    const auth = await getCustomerAuth().$context;
    const identity = await makeCustomer();
    const session = await auth.internalAdapter.createSession(identity.id);
    const signature = createHmac("sha256", auth.secret).update(session.token).digest("base64");
    const signed = encodeURIComponent(`${session.token}.${signature}`);

    const asCustomer = new Headers({ cookie: `${CUSTOMER_COOKIE_PREFIX}.session_token=${signed}` });
    await expect(getCustomerFromHeaders(asCustomer)).resolves.toMatchObject({ id: identity.id });
    // The same value under the staff cookie name opens nothing, and a staff cookie opens nothing for a customer.
    const asStaff = new Headers({ cookie: `kaleva.session_token=${signed}` });
    await expect(getStaffSessionFromHeaders(asStaff)).resolves.toBeNull();
    await expect(getStaffSessionFromHeaders(asCustomer)).resolves.toBeNull();
    await expect(getCustomerFromHeaders(asStaff)).resolves.toBeNull();
    await expect(
      getCustomerFromHeaders(new Headers({ cookie: `${CUSTOMER_COOKIE_PREFIX}.session_token=forged.value` })),
    ).resolves.toBeNull();
  });
});

describe("the first order needs Google and a number", () => {
  it("sends someone who has not signed in to sign in, and writes nothing", async () => {
    const t = await newTable();
    const db = harness.db().owner.db;
    const [before] = await db.select({ n: count() }).from(sessionParticipants);
    const e = await expectApp(
      placeOrder(t, null, key(), { ...cart(), customer: { name: "Typed Name", phone: "98765 43210" } }),
      "unauthenticated",
      "sign_in_required",
    );
    expect(e.status).toBe(401);
    const [after] = await db.select({ n: count() }).from(sessionParticipants);
    expect(after?.n).toBe(before?.n);
  });

  it("asks a signed-in customer for the number only, with the name taken from Google", async () => {
    const t = await newTable();
    const who = await makeCustomer("Asha Rao");
    await expectApp(placeOrder(t, null, key(), cart(), who), "validation_failed", "customer_required");
    const bad = await expectApp(
      placeOrder(t, null, key(), { ...cart(), customer: { phone: "12345" } }, who),
      "validation_failed",
      "customer_required",
    );
    expect(bad.fields?.["phone"]).toBeDefined();
  });

  it("places the order under the Google name, ties it to the account and keeps the number unverified", async () => {
    const t = await newTable();
    const who = await makeCustomer("Asha <b>Rao</b>");
    const k = key();
    const placed = await placeOrder(t, null, k, { ...cart(), customer: { phone: "98765 43210" } }, who);
    expect(placed.newParticipant).toBe(true);
    expect(placed.participantName).toBe("Asha bRao/b");
    const [row] = await withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
      tx.select().from(sessionParticipants).where(eq(sessionParticipants.customerUserId, who.id)),
    );
    expect(row?.displayName).toBe("Asha bRao/b");
    expect(row?.phoneVerified).toBe(false);
    expect(row?.verificationMethod).toBeNull();
    expect(decryptPhone(row!.phoneEncrypted)).toBe("+919876543210");
    expect(row?.phoneEncrypted).not.toContain("9876543210");
    // The same request again is the same order and the same person.
    const again = await placeOrder(t, null, k, { ...cart(), customer: { phone: "98765 43210" } }, who);
    expect(again.order.id).toBe(placed.order.id);
    const rows = await withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
      tx.select().from(sessionParticipants).where(eq(sessionParticipants.customerUserId, who.id)),
    );
    expect(rows).toHaveLength(1);
  });

  it("remembers the number, so the next table only needs the Google sign-in", async () => {
    const who = await makeCustomer();
    await placeOrder(await newTable(), null, key(), { ...cart(), customer: { phone: "91234 56789" } }, who);
    const returning = await reload(who);
    expect(returning.phoneEncrypted).not.toBeNull();
    expect(decryptPhone(returning.phoneEncrypted!)).toBe("+919123456789");
    const next = await placeOrder(await newTable(), null, key(), cart(), returning);
    expect(next.newParticipant).toBe(true);
    const rows = await withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
      tx.select().from(sessionParticipants).where(eq(sessionParticipants.customerUserId, who.id)),
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => decryptPhone(r.phoneEncrypted))).toEqual(["+919123456789", "+919123456789"]);
  });

  it("lets someone already at the table order again without signing in", async () => {
    const t = await newTable();
    const who = await makeCustomer();
    const k = key();
    await placeOrder(t, null, k, { ...cart(), customer: { phone: "98765 43210" } }, who);
    const { participantTokenFor } = await import("@/modules/orders");
    const token = participantTokenFor(k, t.tableId);
    const more = await placeOrder(t, token, key(), cart(), null);
    expect(more.newParticipant).toBe(false);
  });
});
