import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { forSystem, withScope } from "@/lib/db/scope";
import { clearOutboxConsumers } from "@/lib/outbox";
import { createPlatformAdmin } from "@/modules/platform";
import {
  assertAddonAllowed,
  assertPosAllowed,
  branchEntitlements,
  billingNotices,
  cancelAutopay,
  createCheckout,
  getBillingOverview,
  getOrganizationBilling,
  grantEntitlementDays,
  handleBillingWebhook,
  listCatalog,
  listPromos,
  loadOrganizationAccess,
  mandates,
  planPrices,
  plans,
  quoteCheckout,
  readBillingSettings,
  recordOfflinePayment,
  refundSubscriptionPayment,
  requireEntitlement,
  runBillingSweep,
  saveBillingConfig,
  savePrice,
  savePromo,
  saveProduct,
  setAddonRenewal,
  signWebhookBody,
  startAutopay,
  subscriptionInvoices,
  subscriptionPayments,
} from "@/modules/subscriptions";
import { forTenant } from "@/modules/access";
import { expectRejection } from "../support/assertions";
import { makeTenant, PASSWORD, uniqueEmail, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Subscription, entitlements, payments and the Super Admin's control of all of it. Everything here goes through the real
 * services against a real schema: dates decide access, only a signed webhook turns a payment into time, and the same webhook
 * twice never adds a second period.
 */
const harness = withTestDatabase();
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const SECRET = process.env.BILLING_WEBHOOK_SECRET as string;

let admin: { id: string };
let seq = 0;

function signed(body: Record<string, unknown>, secret = SECRET) {
  const raw = JSON.stringify({ id: `evt_${Date.now()}_${++seq}`, ...body });
  return { raw, sig: signWebhookBody(raw, secret), id: (JSON.parse(raw) as { id: string }).id };
}

const scope = (orgId: string) => ({ orgId, branchIds: "*" as const, system: true });

async function core(orgId: string, branchId: string) {
  // The first look creates an outlet's entitlements, so look before reading.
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

/** Moves an outlet's core dates, as if time had passed, without going through the services under test. */
async function setCoreDates(orgId: string, branchId: string, dates: { paidThrough?: Date | null; trialEndsAt?: Date | null }) {
  // Outlets get their entitlements the first time they are looked at, so look first.
  await withScope(scope(orgId), (tx) => loadOrganizationAccess(tx, orgId));
  await withScope(scope(orgId), async (tx) => {
    const [plan] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.slug, "kaleva-pos"));
    await tx
      .update(branchEntitlements)
      .set(dates)
      .where(and(eq(branchEntitlements.branchId, branchId), eq(branchEntitlements.productId, plan!.id)));
  });
}

async function payAndConfirm(T: Tenant, lines: { branchId: string; productSlug: string; durationDays: number }[], promoCode?: string) {
  const started = await createCheckout(T.ownerCtx, { lines, ...(promoCode ? { promoCode } : {}) }, `key-${Date.now()}-${++seq}`);
  const payment = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, started.paymentId)));
  const e = signed({
    type: "payment.succeeded",
    organizationId: T.orgId,
    paymentId: started.paymentId,
    providerPaymentId: `pay_${Date.now()}_${++seq}`,
    amountPaise: payment[0]!.totalPaise,
  });
  const result = await handleBillingWebhook(e.raw, e.sig);
  return { started, result, paymentId: started.paymentId, total: payment[0]!.totalPaise };
}

beforeAll(async () => {
  harness.db();
  clearOutboxConsumers();
  const created = await createPlatformAdmin({ email: uniqueEmail("billing-super"), name: "Billing Super", password: PASSWORD });
  admin = { id: created.id };
}, 120_000);

describe("trial and the catalogue", () => {
  it("starts a trial on every outlet with the trial add-ons, at the configured length", async () => {
    const T = await makeTenant("bill-trial");
    const o = await getBillingOverview(T.ownerCtx);
    expect(o.outlets).toHaveLength(2);
    for (const outlet of o.outlets) {
      expect(outlet.core?.state).toBe("trial");
      expect(outlet.mode).toBe("full");
      expect(outlet.addons.find((a) => a.slug === "inventory")?.state).toBe("trial");
      expect(outlet.addons.find((a) => a.slug === "crm")).toBeUndefined();
    }
  });

  it("does not sell CRM, and refuses to put it in a checkout", async () => {
    const T = await makeTenant("bill-crm");
    await expect(
      quoteCheckout(T.ownerCtx, { lines: [{ branchId: T.branchId, productSlug: "crm", durationDays: 30 }] }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  });
});

describe("checkout and verified payment", () => {
  it("prices from the catalogue on the server, and a started checkout activates nothing", async () => {
    const T = await makeTenant("bill-quote");
    const quote = await quoteCheckout(T.ownerCtx, {
      lines: [
        { branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 },
        { branchId: T.secondBranchId, productSlug: "kaleva-pos", durationDays: 30 },
      ],
    });
    expect(quote.totalPaise).toBe(49900 * 2);
    const before = await core(T.orgId, T.branchId);
    const started = await createCheckout(
      T.ownerCtx,
      { lines: [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }] },
      `key-quote-${Date.now()}`,
    );
    expect(started.status).toBe("pending");
    expect(started.checkoutUrl).toContain("/sandbox/payment/");
    // Coming back from the payment page changes nothing: only a signed webhook does.
    const after = await core(T.orgId, T.branchId);
    expect(after.paidThrough).toBeNull();
    expect(after.trialEndsAt?.getTime()).toBe(before.trialEndsAt?.getTime());
  });

  it("refuses a checkout from anyone but the owner", async () => {
    const T = await makeTenant("bill-owner");
    const cashier = await T.cashierCtx();
    await expect(
      createCheckout(cashier, { lines: [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }] }, `key-c-${Date.now()}`),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("returns the same payment for the same idempotency key", async () => {
    const T = await makeTenant("bill-idem");
    const key = `key-idem-${Date.now()}`;
    const lines = [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }];
    const a = await createCheckout(T.ownerCtx, { lines }, key);
    const b = await createCheckout(T.ownerCtx, { lines }, key);
    expect(b.paymentId).toBe(a.paymentId);
    const rows = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.organizationId, T.orgId)));
    expect(rows).toHaveLength(1);
  });

  it("adds exactly 30 days once for a signed success, however often the webhook arrives", async () => {
    const T = await makeTenant("bill-once");
    const trial = (await core(T.orgId, T.branchId)).trialEndsAt!;
    const { paymentId, total } = await payAndConfirm(T, [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }]);
    const ent = await core(T.orgId, T.branchId);
    // The remaining trial is kept, then 30 whole days are added.
    expect(ent.paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);

    // The same event again, and a new event for the same payment: nothing more is added.
    const again = signed({
      type: "payment.succeeded",
      organizationId: T.orgId,
      paymentId,
      providerPaymentId: "pay_second_delivery",
      amountPaise: total,
    });
    await handleBillingWebhook(again.raw, again.sig);
    expect(await handleBillingWebhook(again.raw, again.sig)).toMatchObject({ outcome: "duplicate" });
    expect((await core(T.orgId, T.branchId)).paidThrough?.getTime()).toBe(trial.getTime() + 30 * DAY);

    const invoices = await forTenant(T.ownerCtx, (tx) => tx.select().from(subscriptionInvoices));
    expect(invoices).toHaveLength(1);
    expect(invoices[0]?.amountPaise).toBe(49900);
    const history = await getOrganizationBilling(T.orgId);
    expect(history.events.filter((e) => e.type === "activated" || e.type === "renewed")).toHaveLength(1);
  });

  it("refuses an unsigned, mis-signed or wrongly sized webhook and adds no time", async () => {
    const T = await makeTenant("bill-forged");
    const started = await createCheckout(T.ownerCtx, { lines: [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }] }, `key-f-${Date.now()}`);
    const body = { type: "payment.succeeded", organizationId: T.orgId, paymentId: started.paymentId, providerPaymentId: "pay_forged", amountPaise: 49900 };
    const forged = signed(body, "not-the-secret");
    await expect(handleBillingWebhook(forged.raw, forged.sig)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(handleBillingWebhook(forged.raw, null)).rejects.toMatchObject({ code: "unauthenticated" });
    const short = signed({ ...body, amountPaise: 100 });
    await handleBillingWebhook(short.raw, short.sig);
    expect((await core(T.orgId, T.branchId)).paidThrough).toBeNull();
    const [pay] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, started.paymentId)));
    expect(pay?.status).toBe("failed");
  });

  it("does not let one restaurant's webhook or checkout touch another's payment", async () => {
    const A = await makeTenant("bill-xa");
    const B = await makeTenant("bill-xb");
    const started = await createCheckout(A.ownerCtx, { lines: [{ branchId: A.branchId, productSlug: "kaleva-pos", durationDays: 30 }] }, `key-x-${Date.now()}`);
    const wrongOrg = signed({ type: "payment.succeeded", organizationId: B.orgId, paymentId: started.paymentId, providerPaymentId: "pay_x", amountPaise: 49900 });
    await handleBillingWebhook(wrongOrg.raw, wrongOrg.sig);
    expect((await core(A.orgId, A.branchId)).paidThrough).toBeNull();
    await expect(
      createCheckout(B.ownerCtx, { lines: [{ branchId: A.branchId, productSlug: "kaleva-pos", durationDays: 30 }] }, `key-x2-${Date.now()}`),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("only sells an add-on where the core subscription is running, and lines it up with the core end", async () => {
    const T = await makeTenant("bill-addon");
    await getBillingOverview(T.ownerCtx);
    // Take the trial add-on away so there is something to buy.
    await withScope(scope(T.orgId), async (tx) => {
      const [inv] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.slug, "inventory"));
      await tx.update(branchEntitlements).set({ trialEndsAt: new Date(Date.now() - 2 * DAY) }).where(eq(branchEntitlements.productId, inv!.id));
    });
    await payAndConfirm(T, [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }]);
    const coreRow = await core(T.orgId, T.branchId);
    const quote = await quoteCheckout(T.ownerCtx, { lines: [{ branchId: T.branchId, productSlug: "inventory", durationDays: 30 }] });
    const line = quote.lines[0]!;
    expect(line.aligned).toBe(true);
    expect(line.newPaidThrough.getTime()).toBe(coreRow.paidThrough!.getTime());
    expect(line.amountPaise).toBe(Math.ceil((9900 * line.days) / 30));

    // An outlet whose core subscription ended cannot buy the add-on on its own.
    await setCoreDates(T.orgId, T.secondBranchId, { paidThrough: new Date(Date.now() - 3 * DAY), trialEndsAt: null });
    await expect(
      quoteCheckout(T.ownerCtx, { lines: [{ branchId: T.secondBranchId, productSlug: "inventory", durationDays: 30 }] }),
    ).rejects.toMatchObject({ code: "rule_violation" });
  });
});

describe("the 24-hour payment window and restricted mode", () => {
  it("keeps POS and orders working in the window, pauses Inventory, then restricts after the exact deadline", async () => {
    const T = await makeTenant("bill-window");
    const endedAt = new Date(Date.now() - 2 * HOUR);
    await setCoreDates(T.orgId, T.branchId, { paidThrough: endedAt, trialEndsAt: null });

    await forTenant(T.ownerCtx, async (tx) => {
      await assertPosAllowed(tx, T.orgId, T.branchId, "staff");
      await expect(assertAddonAllowed(tx, T.orgId, "inventory", [T.branchId])).rejects.toMatchObject({ code: "rule_violation" });
    });
    await requireEntitlement(T.ownerCtx, "billing", T.branchId);
    await expect(requireEntitlement(T.ownerCtx, "inventory", T.branchId)).rejects.toMatchObject({ code: "rule_violation" });

    const o = await getBillingOverview(T.ownerCtx);
    const outlet = o.outlets.find((x) => x.branchId === T.branchId)!;
    expect(outlet.mode).toBe("grace");
    expect(outlet.core?.graceEndsAt?.getTime()).toBe(endedAt.getTime() + 24 * HOUR);
    expect(o.paymentDeadline?.getTime()).toBe(endedAt.getTime() + 24 * HOUR);

    // After the deadline: restricted. New orders are refused with a reason the screens can show.
    await setCoreDates(T.orgId, T.branchId, { paidThrough: new Date(Date.now() - 25 * HOUR) });
    await forTenant(T.ownerCtx, async (tx) => {
      await expect(assertPosAllowed(tx, T.orgId, T.branchId, "staff")).rejects.toMatchObject({
        code: "rule_violation",
        details: { reason: "subscription_expired" },
      });
    });
    const restricted = (await getBillingOverview(T.ownerCtx)).outlets.find((x) => x.branchId === T.branchId)!;
    expect(restricted.mode).toBe("restricted");
    // The other outlet is unaffected: each outlet has its own dates.
    await forTenant(T.ownerCtx, (tx) => assertPosAllowed(tx, T.orgId, T.secondBranchId, "staff"));
  });

  it("restores everything on payment, and the payment starts from now, not from the old end", async () => {
    const T = await makeTenant("bill-restore");
    await setCoreDates(T.orgId, T.branchId, { paidThrough: new Date(Date.now() - 3 * DAY), trialEndsAt: null });
    const before = Date.now();
    await payAndConfirm(T, [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }]);
    const ent = await core(T.orgId, T.branchId);
    expect(ent.paidThrough!.getTime()).toBeGreaterThanOrEqual(before + 30 * DAY - 1000);
    await forTenant(T.ownerCtx, (tx) => assertPosAllowed(tx, T.orgId, T.branchId, "staff"));
  });

  it("an expired add-on never stops the core subscription", async () => {
    const T = await makeTenant("bill-addon-expired");
    await getBillingOverview(T.ownerCtx);
    await payAndConfirm(T, [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }]);
    await withScope(scope(T.orgId), async (tx) => {
      const [inv] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.slug, "inventory"));
      await tx.update(branchEntitlements).set({ trialEndsAt: new Date(Date.now() - DAY), paidThrough: null }).where(eq(branchEntitlements.productId, inv!.id));
    });
    await forTenant(T.ownerCtx, (tx) => assertPosAllowed(tx, T.orgId, T.branchId, "staff"));
    await expect(requireEntitlement(T.ownerCtx, "inventory", T.branchId)).rejects.toMatchObject({ code: "rule_violation" });
  });
});

describe("promo codes", () => {
  it("is managed by a Super Admin, shows the discount, and counts a redemption only when paid", async () => {
    await savePromo(admin.id, {
      code: "launch20",
      description: "Test",
      discountType: "percent",
      percent: 20,
      productSlugs: [],
      firstPaymentOnly: true,
      perOrgLimit: 1,
      active: true,
      reason: "Launch offer for early restaurants",
    });
    const T = await makeTenant("bill-promo");
    const lines = [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }];
    const quote = await quoteCheckout(T.ownerCtx, { lines, promoCode: " launch 20 " });
    expect(quote.promo?.ok).toBe(true);
    expect(quote.listTotalPaise).toBe(49900);
    expect(quote.discountPaise).toBe(9980);
    expect(quote.totalPaise).toBe(39920);
    expect((await listPromos()).find((p) => p.code === "LAUNCH20")?.redemptions).toBe(0);

    const paid = await payAndConfirm(T, lines, "LAUNCH20");
    expect(paid.total).toBe(39920);
    expect((await listPromos()).find((p) => p.code === "LAUNCH20")?.redemptions).toBe(1);

    // The same restaurant cannot use it again, and the normal price is untouched.
    const second = await quoteCheckout(T.ownerCtx, { lines, promoCode: "LAUNCH20" });
    expect(second.promo?.ok).toBe(false);
    expect(second.totalPaise).toBe(49900);
    await expect(createCheckout(T.ownerCtx, { lines, promoCode: "LAUNCH20" }, `key-p2-${Date.now()}`)).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("stops at the most times a code may be used across restaurants", async () => {
    await savePromo(admin.id, {
      code: "ONLYONE",
      discountType: "amount",
      amountPaise: 10000,
      productSlugs: [],
      firstPaymentOnly: false,
      maxRedemptions: 1,
      perOrgLimit: 1,
      active: true,
      reason: "A single use code for a test",
    });
    const A = await makeTenant("bill-one-a");
    const B = await makeTenant("bill-one-b");
    const lines = (T: Tenant) => [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }];
    await payAndConfirm(A, lines(A), "ONLYONE");
    const quote = await quoteCheckout(B.ownerCtx, { lines: lines(B), promoCode: "ONLYONE" });
    expect(quote.promo?.ok).toBe(false);
  });

  it("covers the whole payment when the code is for the full amount, without a provider", async () => {
    await savePromo(admin.id, {
      code: "FREEMONTH",
      discountType: "percent",
      percent: 100,
      productSlugs: [],
      firstPaymentOnly: false,
      perOrgLimit: 1,
      active: true,
      reason: "Partner restaurants get a free month",
    });
    const T = await makeTenant("bill-free");
    const started = await createCheckout(T.ownerCtx, { lines: [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }], promoCode: "FREEMONTH" }, `key-free-${Date.now()}`);
    expect(started.status).toBe("succeeded");
    expect((await core(T.orgId, T.branchId)).paidThrough).not.toBeNull();
  });
});

describe("UPI AutoPay", () => {
  it("is off until the owner approves it, keeps the paid period when cancelled, and a failed collection is not a cancellation", async () => {
    const T = await makeTenant("bill-auto");
    await payAndConfirm(T, [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }]);
    const paidThrough = (await core(T.orgId, T.branchId)).paidThrough!.getTime();

    const started = await startAutopay(T.ownerCtx);
    let overview = await getBillingOverview(T.ownerCtx);
    expect(overview.mandate?.status).toBe("pending");
    expect(overview.paymentPreference).toBe("prepaid");

    const approve = signed({ type: "mandate.authorised", organizationId: T.orgId, mandateId: started.mandateId, providerMandateId: "m_1" });
    await handleBillingWebhook(approve.raw, approve.sig);
    overview = await getBillingOverview(T.ownerCtx);
    expect(overview.mandate?.status).toBe("active");
    expect(overview.paymentPreference).toBe("autopay");

    const failed = signed({ type: "mandate.charge_failed", organizationId: T.orgId, mandateId: started.mandateId, reason: "Insufficient balance" });
    await handleBillingWebhook(failed.raw, failed.sig);
    overview = await getBillingOverview(T.ownerCtx);
    expect(overview.mandate?.status).toBe("active");
    expect(overview.mandate?.lastFailureReason).toBe("Insufficient balance");

    await cancelAutopay(T.ownerCtx);
    overview = await getBillingOverview(T.ownerCtx);
    expect(overview.mandate).toBeNull();
    expect(overview.paymentPreference).toBe("prepaid");
    expect((await core(T.orgId, T.branchId)).paidThrough!.getTime()).toBe(paidThrough);
    const rows = await forTenant(T.ownerCtx, (tx) => tx.select().from(mandates));
    expect(rows[0]?.status).toBe("cancelled");
  });

  it("never approves a mandate the owner did not start", async () => {
    const T = await makeTenant("bill-auto-forged");
    const started = await startAutopay(T.ownerCtx);
    await cancelAutopay(T.ownerCtx);
    const late = signed({ type: "mandate.authorised", organizationId: T.orgId, mandateId: started.mandateId, providerMandateId: "m_late" });
    await handleBillingWebhook(late.raw, late.sig);
    expect((await getBillingOverview(T.ownerCtx)).mandate).toBeNull();
  });
});

describe("add-on renewal switch", () => {
  it("stops an add-on renewing without cutting it short, and turns it back on", async () => {
    const T = await makeTenant("bill-switch");
    await setAddonRenewal(T.ownerCtx, { branchId: T.branchId, productSlug: "inventory", renew: false });
    let o = await getBillingOverview(T.ownerCtx);
    let inv = o.outlets.find((x) => x.branchId === T.branchId)!.addons.find((a) => a.slug === "inventory")!;
    expect(inv.cancelled).toBe(true);
    expect(inv.state).toBe("trial");
    await setAddonRenewal(T.ownerCtx, { branchId: T.branchId, productSlug: "inventory", renew: true });
    o = await getBillingOverview(T.ownerCtx);
    inv = o.outlets.find((x) => x.branchId === T.branchId)!.addons.find((a) => a.slug === "inventory")!;
    expect(inv.cancelled).toBe(false);
  });
});

describe("notices", () => {
  it("sends each reminder and warning once, however often the sweep runs", async () => {
    const T = await makeTenant("bill-notice");
    await setCoreDates(T.orgId, T.branchId, { paidThrough: new Date(Date.now() + 2 * DAY), trialEndsAt: null });
    await setCoreDates(T.orgId, T.secondBranchId, { paidThrough: new Date(Date.now() + 2 * DAY), trialEndsAt: null });
    const first = await runBillingSweep();
    expect(first.notices).toBeGreaterThanOrEqual(1);
    const mine = () => forSystem((tx) => tx.select().from(billingNotices).where(eq(billingNotices.organizationId, T.orgId)));
    const afterFirst = await mine();
    expect(afterFirst.filter((n) => n.kind === "renewal_reminder")).toHaveLength(1);
    await runBillingSweep();
    expect(await mine()).toHaveLength(afterFirst.length);
  }, 180_000);
});

describe("Super Admin control", () => {
  it("records an offline payment once per reference, and a refund can take the days back", async () => {
    const T = await makeTenant("bill-offline");
    const input = {
      lines: [{ branchId: T.branchId, productSlug: "kaleva-pos", days: 30 }],
      amountPaise: 49900,
      reference: `NEFT-${Date.now()}`,
      reason: "Bank transfer received from the owner",
    };
    const first = await recordOfflinePayment(admin.id, T.orgId, input);
    expect(first.duplicate).toBe(false);
    const paidThrough = (await core(T.orgId, T.branchId)).paidThrough!.getTime();
    expect(await recordOfflinePayment(admin.id, T.orgId, input)).toMatchObject({ duplicate: true });
    expect((await core(T.orgId, T.branchId)).paidThrough!.getTime()).toBe(paidThrough);
    await expectRejection(
      recordOfflinePayment(admin.id, T.orgId, { ...input, reference: "x", reason: "short" }),
      /Check the highlighted fields/,
    );

    await refundSubscriptionPayment(admin.id, T.orgId, first.paymentId, { amountPaise: 49900, revokeAccess: true, reason: "Charged twice by mistake" });
    const after = await core(T.orgId, T.branchId);
    expect(after.paidThrough!.getTime()).toBeLessThan(paidThrough);
    const [pay] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, first.paymentId)));
    expect(pay?.status).toBe("refunded");
    await expect(
      refundSubscriptionPayment(admin.id, T.orgId, first.paymentId, { amountPaise: 1, revokeAccess: false, reason: "Over refunding it again" }),
    ).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("changes a price and the new price applies to the next quote only", async () => {
    const T = await makeTenant("bill-price");
    const catalog = await listCatalog();
    const pos = catalog.find((p) => p.slug === "kaleva-pos")!;
    const lines = [{ branchId: T.branchId, productSlug: "kaleva-pos", durationDays: 30 }];
    const started = await createCheckout(T.ownerCtx, { lines }, `key-price-${Date.now()}`);
    await savePrice(admin.id, { productId: pos.id, durationDays: 30, pricePaise: 59900, active: true, reason: "Price review for next quarter" });
    expect((await quoteCheckout(T.ownerCtx, { lines })).totalPaise).toBe(59900);
    // The payment already started keeps the price it was quoted at.
    const [pay] = await forSystem((tx) => tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, started.paymentId)));
    expect(pay?.totalPaise).toBe(49900);
    await savePrice(admin.id, { productId: pos.id, durationDays: 30, pricePaise: 49900, active: true, reason: "Price review reversed" });
    await expect(savePrice(admin.id, { productId: pos.id, durationDays: 30, pricePaise: 100, active: true, reason: "short" })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("can switch a price off, add an add-on and edit the product, and refuses a second core product", async () => {
    const catalog = await listCatalog();
    const inv = catalog.find((p) => p.slug === "inventory")!;
    await saveProduct(admin.id, { id: inv.id, name: "Inventory", description: "Stock control", active: true, sellable: true, sortOrder: 10, reason: "Wording update for the pricing page" });
    const made = await saveProduct(admin.id, {
      slug: "analytics-plus",
      kind: "addon",
      name: "Analytics Plus",
      active: true,
      sellable: false,
      sortOrder: 40,
      reason: "A future add-on kept off sale",
    });
    expect(made.id).toBeDefined();
    await expect(
      saveProduct(admin.id, { slug: "second-core", kind: "core", name: "Second core", active: true, sellable: true, sortOrder: 1, reason: "Trying to add another core product" }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    await savePrice(admin.id, { productId: inv.id, durationDays: 90, pricePaise: 29700, active: false, reason: "Pause the 90 day inventory price" });
    const T = await makeTenant("bill-off");
    await setCoreDates(T.orgId, T.branchId, { paidThrough: new Date(Date.now() + 5 * DAY), trialEndsAt: null });
    await expect(
      quoteCheckout(T.ownerCtx, { lines: [{ branchId: T.branchId, productSlug: "inventory", durationDays: 90 }] }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await savePrice(admin.id, { productId: inv.id, durationDays: 90, pricePaise: 29700, active: true, reason: "Switch the 90 day price back on" });
  });

  it("changes the payment window and the trial length without a deploy", async () => {
    const before = (await readBillingSettings()).config;
    await saveBillingConfig(admin.id, { ...before, graceHours: 1, trialDays: 3, trialAddons: [] }, "Shorter trial and window for a test");
    const T = await makeTenant("bill-config");
    const o = await getBillingOverview(T.ownerCtx);
    const days = (o.outlets[0]!.core!.endsAt!.getTime() - Date.now()) / DAY;
    expect(days).toBeLessThanOrEqual(3.01);
    expect(o.outlets[0]!.addons.find((a) => a.slug === "inventory")).toBeUndefined();
    await setCoreDates(T.orgId, T.branchId, { paidThrough: new Date(Date.now() - 2 * HOUR), trialEndsAt: null });
    expect((await getBillingOverview(T.ownerCtx)).outlets.find((x) => x.branchId === T.branchId)?.mode).toBe("restricted");
    await expect(saveBillingConfig(admin.id, { ...before, graceHours: 5000 }, "Too long for anyone to want")).rejects.toMatchObject({ code: "validation_failed" });
    await saveBillingConfig(admin.id, before, "Put the settings back after the test");
  });

  it("gives free days and records them", async () => {
    const T = await makeTenant("bill-grant");
    await setCoreDates(T.orgId, T.branchId, { paidThrough: new Date(Date.now() - 3 * DAY), trialEndsAt: null });
    await grantEntitlementDays(admin.id, T.orgId, { branchId: T.branchId, productSlug: "kaleva-pos", days: 10, reason: "Apology for the delay" });
    const o = await getOrganizationBilling(T.orgId);
    expect(o.outlets.find((x) => x.branchId === T.branchId)?.core?.state).toBe("active");
    expect(o.events.some((e) => e.type === "granted")).toBe(true);
  });
});

describe("privacy of plan data", () => {
  it("never exposes plan tables for writing to the runtime role", async () => {
    const T = await makeTenant("bill-readonly");
    await expect(
      forTenant(T.ownerCtx, (tx) => tx.update(planPrices).set({ pricePaise: 1 })),
    ).rejects.toThrow();
  });
});
