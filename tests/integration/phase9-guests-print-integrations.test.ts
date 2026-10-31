import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { withPlatformRole } from "@/lib/db/scope";
import { clearOutboxConsumers } from "@/lib/outbox";
import { entitlementOverrides } from "@/modules/subscriptions";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { getReceiptViewData, issueReceiptToken, bills } from "@/modules/billing";
import {
  adjustLoyaltyPoints,
  applyCouponToBill,
  createCoupon,
  createCustomer,
  getCustomer,
  getFeedbackSummary,
  getRetentionSummary,
  linkBillToCustomer,
  listCustomers,
  listMarketingAudience,
  orgCustomers,
  redeemLoyaltyPoints,
  revealCustomerPhone,
  saveLoyaltyRules,
  setCouponActive,
  setCustomerConsent,
  submitFeedback,
} from "@/modules/crm";
import {
  authenticateApiKey,
  createApiKey,
  createWebhookEndpoint,
  getSalesFeed,
  listApiKeys,
  listWebhookEndpoints,
  processWebhookDeliveries,
  registerWebhookConsumer,
  revokeApiKey,
  sendTestWebhook,
  signWebhook,
  webhookDeliveries,
  webhookEndpoints,
} from "@/modules/integrations";
import { loadTableMenu } from "@/modules/publicsite";
import { exportReportCsv } from "@/modules/reports";
import { listTranslatable, saveCategoryTranslation, saveItemTranslation } from "@/modules/translations";
import {
  ackBridgeJob,
  claimBridgeJobs,
  getPrintJob,
  listPrintJobs,
  markPrintJob,
  printReceipt,
  printTestPage,
  registerPrintingConsumer,
  savePrinter,
} from "@/modules/printing";
import { confirmOrder } from "@/modules/orders";
import { resolveQrToken } from "@/modules/tables";
import { makeWorld, openBillAt, payInFull, type World } from "../support/world";
import { withTestDatabase } from "../support/harness";
import { decryptPhone } from "@/modules/orders";

// The webhook sender goes to the internet. The tests replace it, so they check what is sent without sending it.
const sent: { url: string; body: string; headers: Record<string, string> }[] = [];
let nextStatus = 200;
vi.mock("@/modules/integrations/ssrf", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/modules/integrations/ssrf")>();
  return {
    ...original,
    postSafely: async (url: URL, body: string, headers: Record<string, string>) => {
      sent.push({ url: url.toString(), body, headers });
      return { status: nextStatus, error: null };
    },
  };
});

const harness = withTestDatabase();
let w: World;

beforeAll(async () => {
  harness.db();
  clearOutboxConsumers();
  registerWebhookConsumer();
  registerPrintingConsumer();
  w = await makeWorld("p9b");
}, 180_000);

const ctx = () => w.T.ownerCtx;
const branch = () => w.T.branchId;

describe("Guests, consent and phone privacy (Tech_9.4)", () => {
  let guestId = "";

  it("stores the number scrambled and shows it masked", async () => {
    const created = await createCustomer(ctx(), { name: "Meera Shah", phone: "98765 43210", consents: { marketing_sms: true, loyalty: true } });
    guestId = created.id;
    const [row] = await harness.db().owner.db.select().from(orgCustomers).where(eq(orgCustomers.id, guestId));
    expect(row?.phone).not.toContain("9876543210");
    expect(row?.phone).toMatch(/^v1\./);
    expect(decryptPhone(row!.phone!)).toBe("+919876543210");
    expect(row?.phoneVerified).toBe(false);

    const list = await listCustomers(ctx());
    const view = list.find((g) => g.id === guestId)!;
    expect(view.maskedPhone).not.toContain("9876543210");
    expect(view.maskedPhone).toMatch(/^\+91 98/);
    expect(JSON.stringify(await getCustomer(ctx(), guestId))).not.toContain("9876543210");
  });

  it("refuses a repeated number, a bad number and a bad name", async () => {
    await expect(createCustomer(ctx(), { name: "Someone", phone: "+91 98765-43210" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createCustomer(ctx(), { name: "Someone", phone: "12345" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createCustomer(ctx(), { name: "<b>x</b>", phone: "9876543211" })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("shows the full number only with the permission, and writes it to the activity log", async () => {
    expect(await revealCustomerPhone(ctx(), guestId)).toBe("+919876543210");
    // A Cashier can see guests only if given the permission; here they hold neither.
    await expect(revealCustomerPhone(await w.T.cashierCtx(), guestId)).rejects.toMatchObject({ code: "forbidden" });
    const log = await harness
      .db()
      .owner.db.execute(
        (await import("drizzle-orm")).sql`select count(*)::int as n from audit_logs where action = 'customer.phone_viewed' and organization_id = ${w.T.orgId}`,
      );
    expect((log.rows[0] as { n: number }).n).toBe(1);
  });

  it("records consent as history and lists only people who agreed for marketing", async () => {
    // Marketing needs the CRM module, which is not for sale yet. A Super Admin can switch it on for a restaurant.
    await withPlatformRole({ orgId: w.T.orgId }, (tx) =>
      tx.insert(entitlementOverrides).values({ organizationId: w.T.orgId, featureKey: "crm", enabled: true }),
    );
    expect((await listMarketingAudience(ctx())).some((g) => g.id === guestId)).toBe(true);
    await setCustomerConsent(ctx(), guestId, "marketing_sms", false);
    expect((await listMarketingAudience(ctx())).some((g) => g.id === guestId)).toBe(false);
    await setCustomerConsent(ctx(), guestId, "marketing_sms", true);
    expect((await listMarketingAudience(ctx())).some((g) => g.id === guestId)).toBe(true);
    const rows = await harness.db().owner.db.execute((await import("drizzle-orm")).sql`select granted from customer_consents where customer_id = ${guestId} and purpose = 'marketing_sms' order by created_at`);
    expect(rows.rows.map((r) => (r as { granted: boolean }).granted)).toEqual([true, false, true]);
    await expect(setCustomerConsent(ctx(), guestId, "everything" as never, true)).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("never merges or links visits by an unverified phone", async () => {
    const [row] = await harness.db().owner.db.select().from(orgCustomers).where(eq(orgCustomers.id, guestId));
    expect(row?.visitCount).toBe(0);
    // A guest who ordered with the same number at a table is not linked automatically.
    const { bill } = await openBillAt(w, "Guest-phone");
    await payInFull(w, bill.id, bill.duePaise);
    const [after] = await harness.db().owner.db.select().from(orgCustomers).where(eq(orgCustomers.id, guestId));
    expect(after?.visitCount).toBe(0);
    expect(after?.totalSpendPaise).toBe(0);
  });
});

describe("Loyalty points and coupons (PRD_9.4.2)", () => {
  let guestId = "";

  beforeAll(async () => {
    guestId = (await createCustomer(ctx(), { name: "Points Person", phone: "9876543299", consents: { loyalty: true } })).id;
  });

  it("is off until the Admin switches it on, and only an Admin sets the rules", async () => {
    const { bill } = await openBillAt(w, "Loyal-off");
    await payInFull(w, bill.id, bill.duePaise);
    expect((await linkBillToCustomer(ctx(), guestId, bill.id)).pointsAwarded).toBe(0);
    await expect(saveLoyaltyRules(await w.T.cashierCtx(), { enabled: true, pointsPerBlock: 1, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 10 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(saveLoyaltyRules(ctx(), { enabled: true, pointsPerBlock: 0, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 10 })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("awards points once per paid bill, to a guest who agreed", async () => {
    await saveLoyaltyRules(ctx(), { enabled: true, pointsPerBlock: 2, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 5 });
    const { bill } = await openBillAt(w, "Loyal-on", 2); // 2 x 250 + 5% = 525
    // Only a paid bill can be attached.
    await expect(linkBillToCustomer(ctx(), guestId, bill.id)).rejects.toMatchObject({ code: "rule_violation" });
    await payInFull(w, bill.id, bill.duePaise);
    const result = await linkBillToCustomer(ctx(), guestId, bill.id);
    expect(result.pointsAwarded).toBe(10); // floor(52500 / 10000) = 5 blocks x 2 points
    await expect(linkBillToCustomer(ctx(), guestId, bill.id)).rejects.toMatchObject({ code: "rule_violation" });

    const guest = await getCustomer(ctx(), guestId);
    expect(guest).toMatchObject({ visitCount: 2, loyaltyBalance: 10 });
    expect(guest.totalSpendPaise).toBeGreaterThan(52500);
    expect(guest.ledger.some((l) => l.reason === "order_earned" && l.pointsChange === 10)).toBe(true);

    // A guest who did not agree to points gets visits and spend, but no points.
    const quiet = await createCustomer(ctx(), { name: "No Points", phone: "9876543288" });
    const second = await openBillAt(w, "Loyal-quiet");
    await payInFull(w, second.bill.id, second.bill.duePaise);
    expect((await linkBillToCustomer(ctx(), quiet.id, second.bill.id)).pointsAwarded).toBe(0);
  });

  it("spends points as a discount, never more than the guest has, and never twice", async () => {
    const { bill } = await openBillAt(w, "Redeem"); // subtotal 25000
    await expect(redeemLoyaltyPoints(ctx(), guestId, bill.id, 3)).rejects.toMatchObject({ code: "rule_violation" }); // below the minimum
    await expect(redeemLoyaltyPoints(ctx(), guestId, bill.id, 50)).rejects.toMatchObject({ code: "rule_violation" }); // more than they have
    const r = await redeemLoyaltyPoints(ctx(), guestId, bill.id, 6);
    expect(r.discountPaise).toBe(600);
    const guest = await getCustomer(ctx(), guestId);
    expect(guest.loyaltyBalance).toBe(4);
    const [b] = await harness.db().owner.db.select().from(bills).where(eq(bills.id, bill.id));
    expect(b?.discountPaise).toBe(600);

    await expect(adjustLoyaltyPoints(ctx(), guestId, -100, "mistake")).rejects.toMatchObject({ code: "rule_violation" });
    expect((await adjustLoyaltyPoints(ctx(), guestId, 6, "Birthday gift")).balance).toBe(10);
    await expect(adjustLoyaltyPoints(ctx(), guestId, 5, "")).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("checks every coupon rule on the server", async () => {
    await createCoupon(ctx(), { code: "TENOFF", type: "percent", value: 1000, maxUses: 1 });
    await createCoupon(ctx(), { code: "FLAT50", type: "amount", value: 5000, minBillPaise: 40000 });
    await createCoupon(ctx(), { code: "PAST", type: "percent", value: 500, validFrom: "2020-01-01", validTo: "2020-12-31" });
    await expect(createCoupon(ctx(), { code: "tenoff", type: "percent", value: 100 })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createCoupon(ctx(), { code: "X", type: "percent", value: 100 })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createCoupon(ctx(), { code: "TOOBIG", type: "percent", value: 10001 })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createCoupon(await w.T.cashierCtx(), { code: "SNEAKY", type: "percent", value: 500 })).rejects.toMatchObject({ code: "forbidden" });

    const a = await openBillAt(w, "Coupon-a");
    const b = await openBillAt(w, "Coupon-b");
    // Unknown, expired and too-small bills all get the same refusal text.
    await expect(applyCouponToBill(ctx(), a.bill.id, "NOPE")).rejects.toThrow(/cannot be used/);
    await expect(applyCouponToBill(ctx(), a.bill.id, "PAST")).rejects.toThrow(/cannot be used/);
    await expect(applyCouponToBill(ctx(), a.bill.id, "FLAT50")).rejects.toMatchObject({ code: "rule_violation" }); // bill of 250 is under 400

    // The last use of a coupon goes to one bill only, even when two cashiers apply it together.
    const results = await Promise.allSettled([applyCouponToBill(ctx(), a.bill.id, "TENOFF"), applyCouponToBill(ctx(), b.bill.id, "TENOFF")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const winner = results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ discountPaise: number }>;
    expect(winner.value.discountPaise).toBe(2500);

    // A bill takes one coupon.
    const winnerBill = results[0]!.status === "fulfilled" ? a.bill.id : b.bill.id;
    await expect(applyCouponToBill(ctx(), winnerBill, "FLAT50")).rejects.toMatchObject({ code: "rule_violation" });

    // Switched off means unusable.
    const c = await openBillAt(w, "Coupon-c", 2);
    const coupons = await (await import("@/modules/crm")).listCoupons(ctx());
    const flat = coupons.find((x) => x.code === "FLAT50")!;
    await setCouponActive(ctx(), flat.id, false);
    await expect(applyCouponToBill(ctx(), c.bill.id, "FLAT50")).rejects.toThrow(/cannot be used/);
    await setCouponActive(ctx(), flat.id, true);
    expect((await applyCouponToBill(ctx(), c.bill.id, "flat50")).discountPaise).toBe(5000);
  });

  it("summarises how guests come back", async () => {
    const summary = await getRetentionSummary(ctx());
    expect(summary.guests).toBeGreaterThanOrEqual(3);
    expect(summary.repeatGuests).toBeGreaterThanOrEqual(1);
    expect(summary.activeLast30Days).toBeGreaterThanOrEqual(1);
  });
});

describe("Guest feedback from the receipt link", () => {
  it("takes one rating per paid bill, from the link alone", async () => {
    const { bill } = await openBillAt(w, "Feedback");
    const token = issueReceiptToken(bill.id, branch(), w.T.orgId);
    // The bill is not paid yet, so the link does not take a rating.
    await expect(submitFeedback(token, 5)).rejects.toMatchObject({ code: "not_found" });
    await payInFull(w, bill.id, bill.duePaise);
    await submitFeedback(token, 4, "Lovely tikka");
    await expect(submitFeedback(token, 5)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(submitFeedback(token, 9)).rejects.toMatchObject({ code: "validation_failed" });
    await expect(submitFeedback(token, 3, "<script>")).rejects.toMatchObject({ code: "validation_failed" });
    await expect(submitFeedback(token + "x", 5)).rejects.toMatchObject({ code: "not_found" });
    const summary = await getFeedbackSummary(ctx(), branch());
    expect(summary.count).toBeGreaterThanOrEqual(1);
    expect(summary.recent.some((r) => r.comment === "Lovely tikka")).toBe(true);
    void getReceiptViewData;
  });
});

describe("Printers and the print queue (Tech_9.5)", () => {
  let bridgePrinter = "";
  let key = "";

  it("sets up a printer and prints a test page through the queue", async () => {
    const saved = await savePrinter(ctx(), branch(), { name: "Kitchen printer", kind: "bridge", paperWidthMm: 58, autoPrintTickets: true, active: true });
    bridgePrinter = saved.id;
    await expect(savePrinter(ctx(), branch(), { name: "Bad", kind: "browser", paperWidthMm: 80, autoPrintTickets: true, active: true })).rejects.toMatchObject({ code: "rule_violation" });
    await expect(savePrinter(ctx(), branch(), { name: "Wide", kind: "bridge", paperWidthMm: 70, autoPrintTickets: false, active: true })).rejects.toMatchObject({ code: "validation_failed" });
    key = (await createApiKey(ctx(), { name: "Kitchen bridge", scopes: ["print:bridge"], branchId: branch() })).secret;

    const { jobId } = await printTestPage(ctx(), branch(), bridgePrinter);
    const auth = (await authenticateApiKey(`Bearer ${key}`))!;
    const jobs = await claimBridgeJobs(auth.organizationId, auth.branchId!);
    const mine = jobs.find((j) => j.id === jobId)!;
    expect(mine.paperWidthMm).toBe(58);
    const bytes = Buffer.from(mine.escposBase64, "base64");
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect(bytes.toString("latin1")).toContain("Test page");

    // Not handed out again straight away, and printed once acknowledged.
    expect((await claimBridgeJobs(auth.organizationId, auth.branchId!)).some((j) => j.id === jobId)).toBe(false);
    expect(await ackBridgeJob(auth.organizationId, auth.branchId!, jobId, { ok: true })).toBe(true);
    expect(await ackBridgeJob(auth.organizationId, auth.branchId!, jobId, { ok: true })).toBe(false);
    const list = await listPrintJobs(ctx(), branch());
    expect(list.find((j) => j.id === jobId)?.status).toBe("printed");
  });

  it("prints kitchen tickets by itself when an order is confirmed, once per ticket", async () => {
    const table = await w.newTable("Print-ticket");
    const { orderAt } = await import("../support/world");
    const placed = await orderAt(w, table, 2);
    await confirmOrder(ctx(), placed.order.id);
    await dispatchPendingOutboxEvents(100);
    await dispatchPendingOutboxEvents(100);
    const auth = (await authenticateApiKey(`Bearer ${key}`))!;
    const jobs = (await claimBridgeJobs(auth.organizationId, auth.branchId!)).filter((j) => j.kind === "ticket");
    expect(jobs).toHaveLength(1);
    expect(Buffer.from(jobs[0]!.escposBase64, "base64").toString("latin1")).toContain("2 x Paneer Tikka");
    // A bridge reporting trouble leaves the job in the queue to try again; the order is untouched.
    await ackBridgeJob(auth.organizationId, auth.branchId!, jobs[0]!.id, { ok: false, error: "Out of paper" });
    const state = (await listPrintJobs(ctx(), branch())).find((j) => j.id === jobs[0]!.id);
    expect(state?.status).toBe("queued");
    expect(state?.lastError).toBe("Out of paper");
  });

  it("queues a receipt for the browser to print, and refuses other outlets and other people", async () => {
    const { bill } = await openBillAt(w, "Print-receipt");
    await payInFull(w, bill.id, bill.duePaise);
    const { jobId } = await printReceipt(ctx(), bill.id);
    const job = await getPrintJob(ctx(), jobId);
    expect(job.text).toContain("TOTAL");
    expect(job.text).toContain("Cash");
    await markPrintJob(ctx(), jobId, { ok: true });
    expect((await getPrintJob(ctx(), jobId)).status).toBe("printed");
    await expect(printReceipt(await w.T.cashierCtx(), bill.id)).resolves.toBeDefined(); // a cashier holds billing access
    await expect(printTestPage(await w.T.cashierCtx(), branch(), bridgePrinter)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("answers an unknown or revoked printer key the same way", async () => {
    expect(await authenticateApiKey("Bearer kv_live_" + "x".repeat(43))).toBeNull();
    expect(await authenticateApiKey("Bearer nonsense")).toBeNull();
    expect(await authenticateApiKey(null)).toBeNull();
    const k = await createApiKey(ctx(), { name: "Temp", scopes: ["print:bridge"], branchId: branch() });
    expect(await authenticateApiKey(`Bearer ${k.secret}`)).not.toBeNull();
    await revokeApiKey(ctx(), k.id);
    expect(await authenticateApiKey(`Bearer ${k.secret}`)).toBeNull();
    await expect(createApiKey(ctx(), { name: "No outlet", scopes: ["print:bridge"] })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createApiKey(ctx(), { name: "Nothing", scopes: [] })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createApiKey(ctx(), { name: "Odd", scopes: ["admin:everything"] })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createApiKey(await w.T.cashierCtx(), { name: "Sneaky", scopes: ["read:sales"] })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("Outbound webhooks (Tech_9.6)", () => {
  let endpointId = "";
  let secret = "";

  it("refuses an address that points inside the network", async () => {
    for (const url of ["http://example.com/h", "https://localhost/h", "https://127.0.0.1/h", "https://169.254.169.254/x", "https://10.1.1.1/h", "https://internal/h"]) {
      await expect(createWebhookEndpoint(ctx(), { url, events: ["bill.paid"] }), url).rejects.toMatchObject({ code: "validation_failed" });
    }
    await expect(createWebhookEndpoint(ctx(), { url: "https://example.com/h", events: [] })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createWebhookEndpoint(ctx(), { url: "https://example.com/h", events: ["order.deleted"] })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createWebhookEndpoint(await w.T.cashierCtx(), { url: "https://example.com/h", events: ["bill.paid"] })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("signs and sends an event once, and the secret is stored encrypted", async () => {
    const created = await createWebhookEndpoint(ctx(), { url: "https://hooks.example.com/kaleva", events: ["bill.paid"], description: "Accounting" });
    endpointId = created.id;
    secret = created.secret;
    const [row] = await harness.db().owner.db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, endpointId));
    expect(row?.secretEncrypted).not.toContain(secret);

    sent.length = 0;
    nextStatus = 200;
    const { bill } = await openBillAt(w, "Hook-1");
    await payInFull(w, bill.id, bill.duePaise); // emits bill.paid
    await dispatchPendingOutboxEvents(100);
    await dispatchPendingOutboxEvents(100); // a second sweep must not queue it again
    const queued = await harness.db().owner.db.select().from(webhookDeliveries).where(eq(webhookDeliveries.endpointId, endpointId));
    expect(queued.filter((d) => d.eventType === "bill.paid")).toHaveLength(1);

    const run = await processWebhookDeliveries({ limit: 20 });
    expect(run.delivered).toBeGreaterThanOrEqual(1);
    const call = sent.find((s) => s.body.includes('"bill.paid"'))!;
    expect(call.url).toBe("https://hooks.example.com/kaleva");
    const header = call.headers["x-kaleva-signature"]!;
    const [t, v1] = header.split(",").map((p) => p.split("=")[1]!) as [string, string];
    expect(v1).toBe(signWebhook(secret, Number(t), call.body));
    expect(JSON.parse(call.body)).toMatchObject({ type: "bill.paid", data: { billId: bill.id } });
    expect(call.body).not.toContain(w.T.owner.email);

    // Delivered, so a later run sends nothing more for it.
    sent.length = 0;
    await processWebhookDeliveries({ limit: 20 });
    expect(sent.filter((s) => s.body.includes('"bill.paid"'))).toHaveLength(0);
  });

  it("retries a failing address with backoff, and switches it off after repeated failure", async () => {
    nextStatus = 500;
    await sendTestWebhook(ctx(), endpointId);
    sent.length = 0;
    await processWebhookDeliveries({ limit: 20 });
    const [d] = await harness.db().owner.db.select().from(webhookDeliveries).where(eq(webhookDeliveries.endpointId, endpointId));
    const failing = (await harness.db().owner.db.select().from(webhookDeliveries).where(eq(webhookDeliveries.eventType, "ping")))[0]!;
    expect(failing.status).toBe("queued");
    expect(failing.attempts).toBe(1);
    expect(failing.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(failing.responseStatus).toBe(500);
    void d;

    // Run it to the limit, one failed delivery at a time, until the address is switched off.
    for (let round = 0; round < 12; round += 1) {
      await sendTestWebhook(ctx(), endpointId).catch(() => undefined);
      for (let attempt = 0; attempt < 9; attempt += 1) {
        await harness.db().owner.db.update(webhookDeliveries).set({ nextAttemptAt: new Date(Date.now() - 1000) }).where(eq(webhookDeliveries.status, "queued"));
        await processWebhookDeliveries({ limit: 50 });
      }
      const [ep] = await harness.db().owner.db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, endpointId));
      if (!ep?.active) break;
    }
    const [ep] = await harness.db().owner.db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, endpointId));
    expect(ep?.active).toBe(false);
    nextStatus = 200;
    expect((await listWebhookEndpoints(ctx())).find((e) => e.id === endpointId)?.active).toBe(false);
  }, 240_000);
});

describe("Sales feed for accounting tools (Tech_9.6.1)", () => {
  it("lets a read:sales key read payments for a day, and nothing else", async () => {
    const { bill } = await openBillAt(w, "Feed");
    await payInFull(w, bill.id, bill.duePaise);
    const created = await createApiKey(ctx(), { name: "Accounts", scopes: ["read:sales"] });
    const auth = (await authenticateApiKey(`Bearer ${created.secret}`))!;
    // The payment sits on the outlet's business day, which can be the UTC day before or after.
    const days = [-1, 0, 1].map((d) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10));
    const rows = (await Promise.all(days.map((d) => getSalesFeed(auth, d)))).flat();
    expect(rows.some((r) => r.billId === bill.id && r.method === "cash")).toBe(true);
    await expect(getSalesFeed(auth, "yesterday")).rejects.toMatchObject({ code: "validation_failed" });
    const keys = await listApiKeys(ctx());
    expect(keys.find((k) => k.id === created.id)?.lastUsedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(keys)).not.toContain(created.secret);
  });

  it("exports an accounting register with invoice numbers", async () => {
    const result = await exportReportCsv(ctx(), "accounting", { branchId: branch() });
    if (result.queued) throw new Error("expected a direct export");
    expect(result.csv.split("\n")[0]).toBe("Invoice date,Invoice number,Subtotal (₹),Discount (₹),Service charge (₹),Tax (₹),Round off (₹),Total (₹),Paid (₹)");
    expect(result.csv).toMatch(/INV\/B1\/\d{4}-\d{2}\/\d{5}/);
  });
});

describe("Menu in more than one language (Tech_9.7)", () => {
  it("shows the Hindi name where there is one and the original where there is not", async () => {
    await saveItemTranslation(ctx(), w.itemId, { name: "पनीर टिक्का", description: "तंदूर में भुना हुआ" });
    await saveCategoryTranslation(ctx(), w.categoryId, { name: "स्टार्टर" });
    const rows = await listTranslatable(ctx());
    expect(rows.find((r) => r.id === w.itemId)?.translatedName).toBe("पनीर टिक्का");

    const table = await w.newTable("Lang-1");
    const scanned = (await resolveQrToken(table.token))!;
    const hindi = await loadTableMenu(scanned, new Date(), "hi");
    const english = await loadTableMenu(scanned, new Date(), "en");
    const item = hindi!.menu.items.find((i) => i.id === w.itemId)!;
    expect(item.name).toBe("पनीर टिक्का");
    expect(hindi!.menu.categories.find((c) => c.id === w.categoryId)?.name).toBe("स्टार्टर");
    expect(english!.menu.items.find((i) => i.id === w.itemId)?.name).toBe("Paneer Tikka");

    // Removing the translation brings the original back; a blank is never shown.
    await saveItemTranslation(ctx(), w.itemId, { name: "" });
    const again = await loadTableMenu(scanned, new Date(), "hi");
    expect(again!.menu.items.find((i) => i.id === w.itemId)?.name).toBe("Paneer Tikka");
    await expect(saveItemTranslation(ctx(), w.itemId, { name: "<b>x</b>" })).rejects.toMatchObject({ code: "validation_failed" });
    await expect(saveItemTranslation(await w.T.cashierCtx(), w.itemId, { name: "x" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("keeps the original names on orders and tickets", async () => {
    await saveItemTranslation(ctx(), w.itemId, { name: "पनीर टिक्का" });
    const { bill } = await openBillAt(w, "Lang-order");
    expect(bill.lines[0]?.itemName).toBe("Paneer Tikka");
    await saveItemTranslation(ctx(), w.itemId, { name: "" });
  });
});

