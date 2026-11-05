import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { forSystem, withScope } from "@/lib/db/scope";
import { resetEnvCache } from "@/lib/env";
import { clearOutboxConsumers } from "@/lib/outbox";
import {
  branchEntitlements,
  cancelAutopay,
  createCheckout,
  getAutopayCheckoutSession,
  getBillingOverview,
  getCheckoutSession,
  handleBillingWebhook,
  loadOrganizationAccess,
  plans,
  signWebhookBody,
  startAutopay,
  subscriptionAutopay,
  subscriptionInvoices,
  subscriptionPayments,
  subscriptionRefunds,
  syncAutopay,
} from "@/modules/subscriptions";
import { forTenant } from "@/modules/access";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Razorpay as the billing provider, end to end against a real schema, with the network faked (nothing here calls Razorpay):
 * a one-time payment and autopay. Money is believed only from a signed webhook, matched to Kaleva's records by Razorpay's own ids,
 * and each charge adds time exactly once.
 */
const harness = withTestDatabase();
const DAY = 24 * 60 * 60 * 1000;
const SECRET = process.env.BILLING_WEBHOOK_SECRET as string;
const POS_30 = 49900;

const saved = { ...process.env };
let seq = 0;
const requests: { url: string; body: Record<string, unknown> }[] = [];
let refundsFail = false;
/** What the faked Razorpay says when asked about a subscription. */
let subscriptionStatus = "created";

function fakeRazorpay() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse((init.body as string) ?? "{}") as Record<string, unknown>;
      requests.push({ url, body });
      const n = ++seq;
      if (init.method === "GET" && url.includes("/v1/subscriptions/")) {
        return Response.json({ id: url.split("/").pop(), status: subscriptionStatus, charge_at: 1900000000 });
      }
      if (url.endsWith("/v1/orders")) return Response.json({ id: `order_T${n}abc`, amount: body.amount, currency: "INR" });
      if (url.endsWith("/v1/plans")) return Response.json({ id: `plan_T${String(n).padStart(13, "0")}` });
      if (url.endsWith("/v1/subscriptions")) return Response.json({ id: `sub_T${n}xyz`, status: "created" });
      if (url.includes("/cancel")) return Response.json({ status: "cancelled" });
      if (url.includes("/refund")) {
        if (refundsFail) return new Response("down", { status: 500 });
        return Response.json({ id: `rfnd_T${n}ref`, amount: body.amount, status: "processed" });
      }
      return new Response("unexpected", { status: 500 });
    }),
  );
}

beforeAll(() => {
  harness.db();
  clearOutboxConsumers();
  process.env.BILLING_PROVIDER = "razorpay";
  process.env.RAZORPAY_KEY_ID = "rzp_test_integrationkey";
  process.env.RAZORPAY_KEY_SECRET = "integration_secret_value";
  resetEnvCache();
  fakeRazorpay();
}, 120_000);

afterAll(() => {
  vi.unstubAllGlobals();
  for (const key of ["BILLING_PROVIDER", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"]) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  resetEnvCache();
});

const scope = (orgId: string) => ({ orgId, branchIds: "*" as const, system: true });

async function core(orgId: string, branchId: string) {
  await withScope(scope(orgId), (tx) => loadOrganizationAccess(tx, orgId));
  return withScope(scope(orgId), async (tx) => {
    const [plan] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.slug, "kaleva-pos"));
    const [row] = await tx
      .select()
      .from(branchEntitlements)
      .where(and(eq(branchEntitlements.branchId, branchId), eq(branchEntitlements.productId, plan!.id)));
    return row!;
  });
}

/** A Razorpay webhook, signed the way Razorpay signs it, with the unique id header Razorpay sends. */
function razorpayEvent(event: string, payload: unknown, eventId = `evt_${Date.now()}_${++seq}`) {
  const raw = JSON.stringify({ entity: "event", account_id: "acc_test", event, payload, created_at: 1 });
  return { raw, sig: signWebhookBody(raw, SECRET), meta: { eventId } };
}
const deliver = (e: ReturnType<typeof razorpayEvent>) => handleBillingWebhook(e.raw, e.sig, e.meta);

const orderPaid = (orderId: string, paymentId: string, amount: number, eventId?: string) =>
  razorpayEvent(
    "order.paid",
    { payment: { entity: { id: paymentId, amount, order_id: orderId, notes: [] } }, order: { entity: { id: orderId, amount, amount_paid: amount, notes: [] } } },
    eventId,
  );

const oneOutlet = (T: Tenant, days = 30) => ({ lines: [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: days }] });

async function paymentRow(id: string) {
  const [row] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, id)));
  return row!;
}

describe("one-time payment with Razorpay", () => {
  it("asks Razorpay for an order for the server's amount, and adds no time until it is paid", async () => {
    const T = await makeTenant("rzp-order");
    const trial = (await core(T.orgId, T.branchId)).trialEndsAt!;
    const before = requests.length;
    const started = await createCheckout(T.ownerCtx, oneOutlet(T), `key-${seq++}-order`);

    expect(started.checkoutUrl).toBe(`/app/plan/pay/${started.paymentId}`);
    const call = requests.slice(before).find((r) => r.url.endsWith("/v1/orders"))!;
    expect(call.body).toMatchObject({ amount: POS_30, currency: "INR", receipt: started.paymentId });

    const pay = await paymentRow(started.paymentId);
    expect(pay).toMatchObject({ provider: "razorpay", status: "pending", totalPaise: POS_30 });
    expect(pay.providerOrderId).toMatch(/^order_/);

    const session = await getCheckoutSession(T.ownerCtx, started.paymentId);
    expect(session).toMatchObject({ state: "ready", orderId: pay.providerOrderId, amountPaise: POS_30, keyId: "rzp_test_integrationkey" });
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();
    expect((await core(T.orgId, T.branchId)).trialEndsAt?.getTime()).toBe(trial.getTime());
  });

  it("adds 30 days once when Razorpay says the order is paid, however often it says so", async () => {
    const T = await makeTenant("rzp-paid");
    const trial = (await core(T.orgId, T.branchId)).trialEndsAt!;
    const started = await createCheckout(T.ownerCtx, oneOutlet(T), `key-${seq++}-paid`);
    const orderId = (await paymentRow(started.paymentId)).providerOrderId!;

    const paid = orderPaid(orderId, "pay_first", POS_30, "evt_paid_1");
    expect(await deliver(paid)).toMatchObject({ outcome: "applied" });
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);
    expect(await getCheckoutSession(T.ownerCtx, started.paymentId)).toEqual({ state: "paid" });

    // The same delivery again, and a new delivery for the same order: nothing more is added.
    expect(await deliver(paid)).toMatchObject({ outcome: "duplicate" });
    await deliver(orderPaid(orderId, "pay_first", POS_30, "evt_paid_2"));
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);
    const invoices = await forTenant(T.ownerCtx, (tx) => tx.select().from(subscriptionInvoices));
    expect(invoices).toHaveLength(1);
  });

  it("ignores an order that is not one of ours, and an amount that is not what was asked", async () => {
    const T = await makeTenant("rzp-bad");
    const started = await createCheckout(T.ownerCtx, oneOutlet(T), `key-${seq++}-bad`);
    const orderId = (await paymentRow(started.paymentId)).providerOrderId!;

    expect(await deliver(orderPaid("order_NotOurs", "pay_x", POS_30))).toMatchObject({ outcome: "ignored" });
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();

    await deliver(orderPaid(orderId, "pay_short", 100));
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();
    expect((await paymentRow(started.paymentId)).status).toBe("failed");
  });

  it("never takes the restaurant from the message: notes naming another restaurant change nothing there", async () => {
    const A = await makeTenant("rzp-notes-a");
    const B = await makeTenant("rzp-notes-b");
    const started = await createCheckout(A.ownerCtx, oneOutlet(A), `key-${seq++}-notes`);
    const orderId = (await paymentRow(started.paymentId)).providerOrderId!;
    const event = razorpayEvent("order.paid", {
      payment: { entity: { id: "pay_n", amount: POS_30, order_id: orderId, notes: { organization_id: B.orgId } } },
      order: { entity: { id: orderId, notes: { organization_id: B.orgId, kaleva_payment_id: started.paymentId } } },
    });
    await deliver(event);
    expect((await core(A.orgId, A.branchId)).paidThrough).not.toBeNull();
    expect((await core(B.orgId, B.branchId)).paidThrough).toBeNull();
  });

  it("records a failure, and still lets a later attempt on the same order succeed", async () => {
    const T = await makeTenant("rzp-retry");
    const started = await createCheckout(T.ownerCtx, oneOutlet(T), `key-${seq++}-retry`);
    const orderId = (await paymentRow(started.paymentId)).providerOrderId!;

    await deliver(razorpayEvent("payment.failed", { payment: { entity: { id: "pay_f", order_id: orderId, error_description: "Payment declined by bank" } } }));
    expect(await paymentRow(started.paymentId)).toMatchObject({ status: "failed", failureReason: "Payment declined by bank" });

    await deliver(orderPaid(orderId, "pay_ok", POS_30));
    expect((await paymentRow(started.paymentId)).status).toBe("succeeded");
    expect((await core(T.orgId, T.branchId)).paidThrough).not.toBeNull();

    // A late failure message cannot undo a payment that went through.
    await deliver(razorpayEvent("payment.failed", { payment: { entity: { id: "pay_late", order_id: orderId, error_description: "late" } } }));
    expect((await paymentRow(started.paymentId)).status).toBe("succeeded");
  });

  it("records a refund against the payment it belongs to", async () => {
    const T = await makeTenant("rzp-refund");
    const started = await createCheckout(T.ownerCtx, oneOutlet(T), `key-${seq++}-refund`);
    const orderId = (await paymentRow(started.paymentId)).providerOrderId!;
    await deliver(orderPaid(orderId, "pay_to_refund", POS_30));
    await deliver(
      razorpayEvent("refund.processed", {
        refund: { entity: { id: "rfnd_1", payment_id: "pay_to_refund", amount: POS_30 } },
        payment: { entity: { id: "pay_to_refund", notes: [] } },
      }),
    );
    const pay = await paymentRow(started.paymentId);
    expect(pay.refundedPaise).toBe(POS_30);
    expect(["refunded", "partially_refunded"]).toContain(pay.status);
  });

  it("keeps one restaurant's payment out of another owner's reach", async () => {
    const A = await makeTenant("rzp-iso-a");
    const B = await makeTenant("rzp-iso-b");
    const started = await createCheckout(A.ownerCtx, oneOutlet(A), `key-${seq++}-iso`);
    await expect(getCheckoutSession(B.ownerCtx, started.paymentId)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("autopay with Razorpay", () => {
  const subscribe = (orgId: string, subscriptionId: string, eventName: string, extra: Record<string, unknown> = {}, eventId?: string) =>
    razorpayEvent(
      eventName,
      {
        subscription: { entity: { id: subscriptionId, status: "active", charge_at: 1900000000, ...extra.subscription as object } },
        ...(extra.payment ? { payment: { entity: extra.payment } } : {}),
      },
      eventId,
    );

  async function setUp(label: string) {
    const T = await makeTenant(label);
    const trial = (await core(T.orgId, T.branchId)).trialEndsAt!;
    const before = requests.length;
    const started = await startAutopay(T.ownerCtx, oneOutlet(T), `auto-${seq++}-${label}`);
    const [row] = await forSystem((tx) => tx.select().from(subscriptionAutopay).where(eq(subscriptionAutopay.id, started.autopayId)));
    return { T, trial, started, row: row!, calls: requests.slice(before) };
  }

  it("makes a 30-day plan and subscription for the server's amount, starting when the trial ends", async () => {
    const { trial, started, row, calls } = await setUp("auto-start");
    expect(started.checkoutUrl).toBe(`/app/plan/pay/autopay/${started.autopayId}`);

    const plan = calls.find((c) => c.url.endsWith("/v1/plans"))!;
    expect(plan.body).toMatchObject({ period: "daily", interval: 30, item: { amount: POS_30, currency: "INR" } });
    const subscription = calls.find((c) => c.url.endsWith("/v1/subscriptions"))!;
    expect(subscription.body).toMatchObject({ total_count: 60, customer_notify: true, start_at: Math.floor(trial.getTime() / 1000) });

    expect(row).toMatchObject({ provider: "razorpay", status: "created", amountPaise: POS_30, periodDays: 30 });
    expect(row.providerSubscriptionId).toMatch(/^sub_/);
  });

  it("opens the approval for the owner, and nothing is charged or added by setting it up", async () => {
    const { T, trial, started, row } = await setUp("auto-session");
    expect(await getAutopayCheckoutSession(T.ownerCtx, started.autopayId)).toMatchObject({
      state: "ready",
      subscriptionId: row.providerSubscriptionId,
      amountPaise: POS_30,
    });
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();
    expect((await core(T.orgId, T.branchId)).trialEndsAt?.getTime()).toBe(trial.getTime());
  });

  it("refuses a promo code, any length but 30 days, and a second autopay while one is on", async () => {
    const { T, row } = await setUp("auto-rules");
    await expect(startAutopay(T.ownerCtx, { ...oneOutlet(T), promoCode: "SAVE10" }, `auto-${seq++}-promo`)).rejects.toMatchObject({ code: "validation_failed" });
    await expect(startAutopay(T.ownerCtx, oneOutlet(T, 90), `auto-${seq++}-90`)).rejects.toMatchObject({ code: "validation_failed" });

    await deliver(subscribe(T.orgId, row.providerSubscriptionId!, "subscription.authenticated", { subscription: { status: "authenticated" } }));
    await expect(startAutopay(T.ownerCtx, oneOutlet(T), `auto-${seq++}-second`)).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("finds an approval whose message never arrived, by asking Razorpay when the owner opens their plan", async () => {
    const { T, started } = await setUp("auto-sync");
    try {
      // Razorpay has not approved it yet: nothing changes.
      subscriptionStatus = "created";
      expect(await syncAutopay(T.ownerCtx)).toEqual({ changed: false });
      expect((await getBillingOverview(T.ownerCtx)).autopay).toBeNull();

      // Approved, but no webhook came.
      subscriptionStatus = "authenticated";
      expect(await syncAutopay(T.ownerCtx)).toEqual({ changed: true });
      expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ status: "authenticated", amountPaise: POS_30 });
      expect(await getAutopayCheckoutSession(T.ownerCtx, started.autopayId)).toEqual({ state: "done" });
      // It adds no time: only a charge does.
      expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();

      // Nothing is waiting any more, so a second look changes nothing.
      expect(await syncAutopay(T.ownerCtx)).toEqual({ changed: false });
    } finally {
      subscriptionStatus = "created";
    }
  });

  it("makes one autopay for a repeated button press", async () => {
    const T = await makeTenant("auto-idem");
    const key = `auto-${seq++}-idem`;
    const a = await startAutopay(T.ownerCtx, oneOutlet(T), key);
    const b = await startAutopay(T.ownerCtx, oneOutlet(T), key);
    expect(b.autopayId).toBe(a.autopayId);
  });

  it("switches on when Razorpay says it is approved, and a charge adds 30 days exactly once", async () => {
    const { T, trial, started, row } = await setUp("auto-charge");
    const sub = row.providerSubscriptionId!;

    await deliver(subscribe(T.orgId, sub, "subscription.authenticated", { subscription: { status: "authenticated" } }));
    expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ status: "authenticated", amountPaise: POS_30 });
    expect(await getAutopayCheckoutSession(T.ownerCtx, started.autopayId)).toEqual({ state: "done" });
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();

    const charge = subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_cycle_1", amount: POS_30, order_id: "order_inv1" } }, "evt_charge_1");
    expect(await deliver(charge)).toMatchObject({ outcome: "applied" });
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);
    expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ status: "active", chargeCount: 1 });

    // Delivered again, and again under a new event id: no extra days, one invoice.
    expect(await deliver(charge)).toMatchObject({ outcome: "duplicate" });
    await deliver(subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_cycle_1", amount: POS_30, order_id: "order_inv1" } }, "evt_charge_1b"));
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);
    expect(await forTenant(T.ownerCtx, (tx) => tx.select().from(subscriptionInvoices))).toHaveLength(1);

    // The next cycle's charge is a different payment, and adds the next 30 days.
    await deliver(subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_cycle_2", amount: POS_30, order_id: "order_inv2" } }));
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 60 * DAY);
    expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ chargeCount: 2 });
    const pays = await forTenant(T.ownerCtx, (tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.provider, "razorpay")));
    expect(pays.filter((p) => p.status === "succeeded")).toHaveLength(2);
  });

  it("adds nothing for a charge that is not the amount that was approved", async () => {
    const { T, row } = await setUp("auto-amount");
    await deliver(subscribe(T.orgId, row.providerSubscriptionId!, "subscription.charged", { payment: { id: "pay_odd", amount: 100, order_id: "order_odd" } }));
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();
    expect((await getBillingOverview(T.ownerCtx)).autopay).toBeNull();
  });

  it("ignores a subscription that is not one of ours", async () => {
    expect(await deliver(subscribe("none", "sub_NotOurs", "subscription.charged", { payment: { id: "pay_z", amount: POS_30 } }))).toMatchObject({ outcome: "ignored" });
  });

  it("stops at once, tells Razorpay first, and keeps the days already paid for", async () => {
    const { T, trial, row } = await setUp("auto-stop");
    const sub = row.providerSubscriptionId!;
    await deliver(subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_s1", amount: POS_30, order_id: "order_s1" } }));
    const before = requests.length;

    expect(await cancelAutopay(T.ownerCtx)).toEqual({ stopped: true });
    const call = requests.slice(before).find((r) => r.url.endsWith(`/subscriptions/${sub}/cancel`))!;
    expect(call.body).toEqual({ cancel_at_cycle_end: false });
    expect((await getBillingOverview(T.ownerCtx)).autopay).toBeNull();
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);
    const [after] = await forSystem((tx) => tx.select().from(subscriptionAutopay).where(eq(subscriptionAutopay.id, row.id)));
    expect(after?.status).toBe("cancelled");
  });

  it("does not look stopped if Razorpay could not be told: autopay stays on and the owner is told", async () => {
    const { T, row } = await setUp("auto-stop-fail");
    await deliver(subscribe(T.orgId, row.providerSubscriptionId!, "subscription.charged", { payment: { id: "pay_f1", amount: POS_30, order_id: "order_f1" } }));
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    await expect(cancelAutopay(T.ownerCtx)).rejects.toMatchObject({ code: "unavailable" });
    vi.stubGlobal("fetch", original);
    expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ status: "active", cancelRequested: false });
  });

  it("refunds in full, and adds no days, for a charge that arrives after autopay was stopped", async () => {
    const { T, trial, row } = await setUp("auto-late");
    const sub = row.providerSubscriptionId!;
    await deliver(subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_l1", amount: POS_30, order_id: "order_l1" } }));
    await cancelAutopay(T.ownerCtx);
    const before = requests.length;

    const late = subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_late", amount: POS_30, order_id: "order_l2" } }, "evt_late_1");
    expect(await deliver(late)).toMatchObject({ outcome: "applied" });
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);

    const refund = requests.slice(before).filter((r) => r.url.endsWith("/payments/pay_late/refund"));
    expect(refund).toHaveLength(1);
    expect(refund[0]?.body).toMatchObject({ amount: POS_30 });
    const [pay] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.providerPaymentId, "pay_late")));
    expect(pay).toMatchObject({ status: "refunded", refundedPaise: POS_30 });

    // The same charge delivered again, and Razorpay's own "refund processed" message, must not refund or count it twice.
    await deliver(late);
    await deliver(subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_late", amount: POS_30, order_id: "order_l2" } }, "evt_late_2"));
    const [refundRow] = await forSystem((tx) => tx.select().from(subscriptionRefunds).where(eq(subscriptionRefunds.paymentId, pay!.id)));
    await deliver(
      razorpayEvent("refund.processed", {
        refund: { entity: { id: refundRow!.providerRefundId, payment_id: "pay_late", amount: POS_30 } },
        payment: { entity: { id: "pay_late", notes: [] } },
      }),
    );
    expect(requests.slice(before).filter((r) => r.url.endsWith("/payments/pay_late/refund"))).toHaveLength(1);
    const [final] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, pay!.id)));
    expect(final?.refundedPaise).toBe(POS_30);
  });

  it("keeps trying the refund until it goes through, because the event fails and Razorpay sends it again", async () => {
    const { T, trial, row } = await setUp("auto-late-retry");
    const sub = row.providerSubscriptionId!;
    await deliver(subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_r1", amount: POS_30, order_id: "order_r1" } }));
    await cancelAutopay(T.ownerCtx);

    refundsFail = true;
    const late = subscribe(T.orgId, sub, "subscription.charged", { payment: { id: "pay_retry", amount: POS_30, order_id: "order_r2" } }, "evt_retry_1");
    await expect(deliver(late)).rejects.toBeTruthy();
    refundsFail = false;
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);

    expect(await deliver(late)).toMatchObject({ outcome: "applied" });
    const [pay] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.providerPaymentId, "pay_retry")));
    expect(pay).toMatchObject({ status: "refunded", refundedPaise: POS_30 });
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);
  });

  it("stops an autopay that was dropped and then approved late, so it can never charge", async () => {
    const { T, row } = await setUp("auto-zombie");
    // The owner stopped it before approving. Razorpay cannot cancel one that was never approved, so it is only marked here.
    await cancelAutopay(T.ownerCtx);
    const before = requests.length;
    await deliver(subscribe(T.orgId, row.providerSubscriptionId!, "subscription.authenticated", { subscription: { status: "authenticated" } }));
    expect(requests.slice(before).some((r) => r.url.endsWith(`/subscriptions/${row.providerSubscriptionId}/cancel`))).toBe(true);
    expect((await getBillingOverview(T.ownerCtx)).autopay).toBeNull();
  });

  it("stops at once when nothing has been charged yet, and the owner can set it up again", async () => {
    const { T, row } = await setUp("auto-early");
    await deliver(subscribe(T.orgId, row.providerSubscriptionId!, "subscription.authenticated", { subscription: { status: "authenticated" } }));
    expect(await cancelAutopay(T.ownerCtx)).toEqual({ stopped: true });
    expect((await getBillingOverview(T.ownerCtx)).autopay).toBeNull();
    await expect(startAutopay(T.ownerCtx, oneOutlet(T), `auto-${seq++}-again`)).resolves.toMatchObject({ autopayId: expect.any(String) });
  });

  it("shows a failing charge, then a halt, and tells the owner", async () => {
    const { T, row } = await setUp("auto-halt");
    const sub = row.providerSubscriptionId!;
    await deliver(subscribe(T.orgId, sub, "subscription.pending", { subscription: { status: "pending" } }));
    expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ status: "pending" });
    await deliver(subscribe(T.orgId, sub, "subscription.halted", { subscription: { status: "halted" } }));
    expect((await getBillingOverview(T.ownerCtx)).autopay).toMatchObject({ status: "halted" });
    expect(await cancelAutopay(T.ownerCtx)).toEqual({ stopped: true });
  });

  it("keeps one restaurant's autopay out of another owner's reach", async () => {
    const A = await setUp("auto-iso-a");
    const B = await makeTenant("auto-iso-b");
    await expect(getAutopayCheckoutSession(B.ownerCtx, A.started.autopayId)).rejects.toMatchObject({ code: "not_found" });
    await expect(startAutopay(B.ownerCtx, oneOutlet(A.T), `auto-${seq++}-cross`)).rejects.toMatchObject({ code: "not_found" });
    await expect(cancelAutopay(B.ownerCtx)).rejects.toMatchObject({ code: "not_found" });
    expect((await getBillingOverview(B.ownerCtx)).autopay).toBeNull();
  });
});
