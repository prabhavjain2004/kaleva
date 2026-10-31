import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { forSystem, withScope } from "@/lib/db/scope";
import { clearOutboxConsumers } from "@/lib/outbox";
import { outboxEvents } from "@/lib/outbox/schema";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { createCategory, createItem, setCategoryStatus, setItemStatus } from "@/modules/menu";
import { addTaxRate } from "@/modules/taxes";
import { createTable, getTableQr } from "@/modules/tables";
import { setHandle } from "@/modules/publicpage";
import { confirmOrder, getTableBoard, placeOrder, type TableContext } from "@/modules/orders";
import {
  createPayLink,
  getOnlinePaymentSetup,
  getOrCreateBillForSession,
  getPayPage,
  handlePaymentWebhook,
  issueRefund,
  nextInvoiceNumber,
  onlinePaymentAttempts,
  payments,
  recordPayment,
  refunds,
  simulateGatewayPayment,
  startOnlinePayment,
  bills,
  getFinancialYear,
} from "@/modules/billing";
import { createBranchRow, currentBusinessDate, readOrganization } from "@/modules/tenancy";
import { createPlatformAdmin } from "@/modules/platform";
import { branches, organizations, organizationMemberships } from "@/modules/tenancy/schema";
import { menuItems } from "@/modules/menu/schema";
import { handles } from "@/modules/publicpage/schema";
import { sessionParticipants } from "@/modules/orders/schema";
import { registerMailConsumers, processEmailJobs } from "@/modules/mail";
import {
  DUNNING,
  assertNewSessionAllowed,
  cancelTenantDeletion,
  changeSubscriptionPlan,
  executeDueDeletions,
  getTenantSubscription,
  handleBillingWebhook,
  listMyInvoices,
  registerUsageConsumer,
  requestTenantDeletion,
  runDunning,
  setFeatureFlagOverride,
  signWebhookBody,
  suspendTenant,
  tenantDeletions,
  subscriptions,
  usageRecords,
  usagePeriod,
  hardLimit,
} from "@/modules/subscriptions";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { PASSWORD, uniqueEmail } from "../support/fixtures";

/**
 * Phase 8 completions: signed billing webhooks, dunning, service invoices, usage and limits,
 * tenant deletion after the grace period, online customer payments, and the business-date fixes.
 */
const harness = withTestDatabase();
const DAY = 24 * 60 * 60 * 1000;
const BILLING_SECRET = process.env.BILLING_WEBHOOK_SECRET as string;
const PAYMENT_SECRET = process.env.PAYMENT_WEBHOOK_SECRET as string;

let admin: { id: string };

type World = {
  T: Tenant;
  itemId: string;
  variantId: string;
  newTable: (label: string) => Promise<TableContext & { token: string }>;
};

async function world(label: string, plan: "starter" | "growth" | "enterprise" = "enterprise"): Promise<World> {
  const T = await makeTenant(label, { plan });
  await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  const cat = await createCategory(T.ownerCtx, { name: `${label} starters` });
  await setCategoryStatus(T.ownerCtx, cat.id, "published");
  const item = await createItem(T.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 25000 }],
  });
  await setItemStatus(T.ownerCtx, item.id, "published");
  return {
    T,
    itemId: item.id,
    variantId: item.variants[0]!.id,
    newTable: async (tableLabel) => {
      const table = await createTable(T.ownerCtx, T.branchId, { label: tableLabel, seats: 4 });
      const qr = await getTableQr(T.ownerCtx, table.id);
      return {
        organizationId: T.orgId,
        branchId: T.branchId,
        tableId: table.id,
        test: false,
        token: qr.url.split("/t/")[1] as string,
      };
    },
  };
}

let guestSeq = 0;
async function order(w: World, table: TableContext, qty = 1) {
  guestSeq += 1;
  return placeOrder(table, null, `device-${guestSeq}-${Date.now()}`, {
    cart: { lines: [{ itemId: w.itemId, variantId: w.variantId, quantity: qty }] },
    customer: { name: "Guest Person", phone: "9876543210" },
  });
}

/** Places an order, confirms it, and returns the bill. */
async function openBill(w: World, label: string) {
  const table = await w.newTable(label);
  const placed = await order(w, table);
  await confirmOrder(w.T.ownerCtx, placed.order.id);
  const board = await getTableBoard(w.T.ownerCtx, w.T.branchId);
  const sessionId = board.find((t) => t.tableId === table.tableId)!.sessionId!;
  const bill = await getOrCreateBillForSession(w.T.ownerCtx, sessionId);
  return { table, bill, sessionId };
}

function signed(secret: string, body: Record<string, unknown>) {
  const raw = JSON.stringify(body);
  return { raw, sig: signWebhookBody(raw, secret) };
}

const periodNow = () => ({
  periodStart: new Date().toISOString(),
  periodEnd: new Date(Date.now() + 30 * DAY).toISOString(),
});

beforeAll(async () => {
  harness.db();
  clearOutboxConsumers();
  registerMailConsumers();
  registerUsageConsumer();
  const email = uniqueEmail("p8c-super");
  const created = await createPlatformAdmin({ email, name: "Super", password: PASSWORD });
  admin = { id: created.id };
}, 120_000);

describe("Billing webhooks and service invoices (Tech_8.3.2, Tech_8.3.4)", () => {
  let w: World;
  beforeAll(async () => {
    w = await world("p8c-hook");
    await getTenantSubscription(w.T.ownerCtx);
  }, 120_000);

  it("refuses a request that is unsigned, mis-signed or signed for other bytes", async () => {
    const body = { id: "evt_bad", type: "subscription.payment_failed", organizationId: w.T.orgId };
    const { raw, sig } = signed(BILLING_SECRET, body);
    await expect(handleBillingWebhook(raw, null)).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(handleBillingWebhook(raw, "deadbeef")).rejects.toMatchObject({ code: "unauthenticated" });
    // The old backdoor signature is gone.
    await expect(handleBillingWebhook(raw, "valid_mock_sig")).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(handleBillingWebhook(raw + " ", sig)).rejects.toMatchObject({ code: "unauthenticated" });
    // A secret for something else does not work either.
    const other = signed(PAYMENT_SECRET, body);
    await expect(handleBillingWebhook(other.raw, other.sig)).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("a charge activates the plan, issues one gapless invoice, and a repeat changes nothing", async () => {
    const body = {
      id: "evt_charge_1",
      type: "subscription.charged",
      organizationId: w.T.orgId,
      providerSubscriptionId: "sub_test_1",
      providerPaymentId: "pay_test_1",
      amountPaise: 118_000,
      ...periodNow(),
    };
    const { raw, sig } = signed(BILLING_SECRET, body);
    expect(await handleBillingWebhook(raw, sig)).toMatchObject({ outcome: "applied" });

    const sub = await getTenantSubscription(w.T.ownerCtx);
    expect(sub.status).toBe("active");

    const invoices = await listMyInvoices(w.T.ownerCtx);
    expect(invoices).toHaveLength(1);
    const inv = invoices[0]!;
    expect(inv.invoiceNumber).toMatch(/^KSI\/\d{4}-\d{2}\/00001$/);
    expect(inv.totalPaise).toBe(118_000);
    expect(inv.taxPaise).toBe(18_000);
    expect(inv.subtotalPaise).toBe(100_000);
    expect(inv.subtotalPaise + inv.taxPaise).toBe(inv.totalPaise);
    expect(inv.taxRateBp).toBe(1800);

    // The same event again: recorded as processed, so it is skipped.
    expect(await handleBillingWebhook(raw, sig)).toMatchObject({ outcome: "duplicate" });
    // A different event id for the same charge must not invoice twice.
    const again = signed(BILLING_SECRET, { ...body, id: "evt_charge_1_retry" });
    await handleBillingWebhook(again.raw, again.sig);
    expect(await listMyInvoices(w.T.ownerCtx)).toHaveLength(1);

    // A second real charge gets the next number, with no gap.
    const next = signed(BILLING_SECRET, { ...body, id: "evt_charge_2", providerPaymentId: "pay_test_2" });
    await handleBillingWebhook(next.raw, next.sig);
    const all = await listMyInvoices(w.T.ownerCtx);
    expect(all.map((i) => i.invoiceNumber).sort()).toEqual([
      inv.invoiceNumber,
      inv.invoiceNumber.replace("00001", "00002"),
    ]);
  });

  it("ignores events it does not understand and events for unknown restaurants", async () => {
    const odd = signed(BILLING_SECRET, { id: "evt_odd", type: "something.else", organizationId: w.T.orgId });
    expect(await handleBillingWebhook(odd.raw, odd.sig)).toMatchObject({ outcome: "unparsed" });
    const unknown = signed(BILLING_SECRET, {
      id: "evt_unknown_org",
      type: "subscription.payment_failed",
      organizationId: "00000000-0000-7000-8000-00000000abcd",
    });
    expect(await handleBillingWebhook(unknown.raw, unknown.sig)).toMatchObject({ outcome: "ignored" });
  });
});

describe("Dunning (Tech_8.3.3)", () => {
  let w: World;
  beforeAll(async () => {
    w = await world("p8c-dun");
    await getTenantSubscription(w.T.ownerCtx);
  }, 120_000);

  const pump = async () => {
    await dispatchPendingOutboxEvents(100);
    await processEmailJobs({ limit: 50 });
  };

  it("moves past_due, grace, suspended on schedule, announces each once, and keeps open tables payable", async () => {
    harness.mail.sent.length = 0;
    // An open table before anything goes wrong.
    const open = await openBill(w, "Open table");

    const fail = signed(BILLING_SECRET, {
      id: "evt_dun_fail",
      type: "subscription.payment_failed",
      organizationId: w.T.orgId,
      providerSubscriptionId: "sub_dun",
      reason: "Card declined",
    });
    await handleBillingWebhook(fail.raw, fail.sig);
    expect((await getTenantSubscription(w.T.ownerCtx)).status).toBe("past_due");

    // Nothing is due yet.
    expect(await runDunning(new Date())).toMatchObject({ moved: 0 });

    const grace = await runDunning(new Date(Date.now() + (DUNNING.pastDueDays + 1) * DAY));
    expect(grace.moved).toBe(1);
    expect((await getTenantSubscription(w.T.ownerCtx)).status).toBe("grace");
    // Running the same moment again does not move it a second time.
    expect(await runDunning(new Date(Date.now() + (DUNNING.pastDueDays + 1) * DAY))).toMatchObject({ moved: 0 });

    const suspendedAt = new Date(Date.now() + (DUNNING.pastDueDays + DUNNING.graceDays + 2) * DAY);
    const suspended = await runDunning(suspendedAt);
    expect(suspended.moved).toBe(1);
    expect((await getTenantSubscription(w.T.ownerCtx)).status).toBe("suspended");
    expect((await readOrganization(w.T.ownerCtx))?.status).toBe("suspended");

    // Guests cannot start a new table, but the open table is served and paid.
    const fresh = await w.newTable("Fresh while suspended");
    await expect(order(w, fresh)).rejects.toThrow(/Online ordering is paused/);
    const paid = await recordPayment(w.T.ownerCtx, open.bill.id, {
      method: "cash",
      amountPaise: open.bill.duePaise,
      idempotencyKey: `dun-pay-${Date.now()}`,
    });
    expect(paid.sessionClosed).toBe(true);

    await pump();
    await pump();
    const tags = harness.mail.sent.map((m) => m.tag);
    expect(tags.filter((t) => t === "subscription-payment-failed")).toHaveLength(1);
    expect(tags.filter((t) => t === "subscription-grace")).toHaveLength(1);
    expect(tags.filter((t) => t === "subscription-suspended")).toHaveLength(1);
  });

  it("a payment lifts a billing suspension and tells the restaurant", async () => {
    harness.mail.sent.length = 0;
    const charge = signed(BILLING_SECRET, {
      id: "evt_dun_charge",
      type: "subscription.charged",
      organizationId: w.T.orgId,
      providerSubscriptionId: "sub_dun",
      providerPaymentId: "pay_dun_1",
      amountPaise: 59_000,
      ...periodNow(),
    });
    await handleBillingWebhook(charge.raw, charge.sig);
    expect((await getTenantSubscription(w.T.ownerCtx)).status).toBe("active");
    expect((await readOrganization(w.T.ownerCtx))?.status).toBe("active");
    const table = await w.newTable("After payment");
    await expect(order(w, table)).resolves.toBeDefined();
    await pump();
    expect(harness.mail.sent.map((m) => m.tag)).toContain("subscription-reactivated");
  });

  it("a trial that ends unpaid expires, then suspends", async () => {
    const t = await world("p8c-trial", "starter");
    const sub = await getTenantSubscription(t.T.ownerCtx);
    expect(sub.status).toBe("trial");
    const afterTrial = new Date(sub.trialEndsAt!.getTime() + DAY);
    expect((await runDunning(afterTrial)).moved).toBeGreaterThanOrEqual(1);
    expect((await getTenantSubscription(t.T.ownerCtx)).status).toBe("expired");
    const later = new Date(afterTrial.getTime() + (DUNNING.expiredDays + 1) * DAY);
    await runDunning(later);
    expect((await getTenantSubscription(t.T.ownerCtx)).status).toBe("suspended");
  });

  it("a payment does not lift a suspension the platform set", async () => {
    const p = await world("p8c-plat");
    await getTenantSubscription(p.T.ownerCtx);
    await suspendTenant(admin.id, p.T.orgId, {
      reason: "Abuse report under review by the team",
      confirmedName: "Restaurant p8c-plat",
    });
    const charge = signed(BILLING_SECRET, {
      id: "evt_plat_charge",
      type: "subscription.charged",
      organizationId: p.T.orgId,
      providerSubscriptionId: "sub_plat",
      providerPaymentId: "pay_plat_1",
      amountPaise: 59_000,
      ...periodNow(),
    });
    await handleBillingWebhook(charge.raw, charge.sig);
    expect((await readOrganization(p.T.ownerCtx))?.status).toBe("suspended");
    expect((await getTenantSubscription(p.T.ownerCtx)).status).toBe("suspended");
    // The payment was still recorded and invoiced.
    expect(await listMyInvoices(p.T.ownerCtx)).toHaveLength(1);
  });
});

describe("Usage and limits (Tech_8.5)", () => {
  it("counts orders from events and stops only new tables past the hard limit", async () => {
    const w = await world("p8c-use", "starter");
    await getTenantSubscription(w.T.ownerCtx);
    // A tiny plan so the limit can be reached: 2 included, hard limit 3.
    await harness.db().owner.db.execute(sql`update plans set max_monthly_orders = 2 where slug = 'starter'`);
    expect(hardLimit(2)).toBe(3);

    const t1 = await w.newTable("U1");
    const t2 = await w.newTable("U2");
    const t3 = await w.newTable("U3");
    const t4 = await w.newTable("U4");
    await order(w, t1);
    await order(w, t2);
    await order(w, t3);
    // Counting is done from the events, so nothing is counted until they are dispatched.
    const before = await forSystem((tx) =>
      tx.select().from(usageRecords).where(eq(usageRecords.organizationId, w.T.orgId)),
    );
    expect(before).toHaveLength(0);
    await dispatchPendingOutboxEvents(100);
    const after = await forSystem((tx) =>
      tx.select().from(usageRecords).where(eq(usageRecords.organizationId, w.T.orgId)),
    );
    expect(after[0]).toMatchObject({ metric: "monthly_orders", period: usagePeriod(), count: 3 });

    // A fourth table is refused. The first table, already open, can still order.
    await expect(order(w, t4)).rejects.toThrow(/Online ordering is paused/);
    await expect(order(w, t1)).resolves.toBeDefined();

    // Practice orders are not counted.
    await withScope({ orgId: w.T.orgId, branchIds: "*" }, async (tx) => {
      await expect(assertNewSessionAllowed(tx, w.T.orgId)).rejects.toMatchObject({ code: "rule_violation" });
    });
  });

  it("refuses a downgrade the restaurant already outgrows", async () => {
    const w = await world("p8c-down", "enterprise");
    // The fixture has two outlets; Starter includes one.
    await expect(
      changeSubscriptionPlan(w.T.ownerCtx, { planSlug: "starter", billingCycle: "monthly" }),
    ).rejects.toMatchObject({ code: "rule_violation" });
    const ok = await changeSubscriptionPlan(w.T.ownerCtx, { planSlug: "growth", billingCycle: "monthly" });
    expect(ok.planSlug).toBe("growth");
  });

  it("does not let a suspended or overdue restaurant switch itself back to active", async () => {
    const w = await world("p8c-stuck", "enterprise");
    for (const status of ["past_due", "grace", "suspended", "expired", "cancelled"] as const) {
      await harness.db().owner.db.update(subscriptions).set({ status }).where(eq(subscriptions.organizationId, w.T.orgId));
      await expect(
        changeSubscriptionPlan(w.T.ownerCtx, { planSlug: "growth", billingCycle: "monthly" }),
        status,
      ).rejects.toMatchObject({ code: "rule_violation" });
    }
    expect((await getTenantSubscription(w.T.ownerCtx)).status).toBe("cancelled");
  });
});

describe("Tenant deletion after the grace period (Tech_8.6.3)", () => {
  it("removes the restaurant's data, keeps the financial records, scrubs guests, and leaves others alone", async () => {
    const keep = await world("p8c-keep");
    const doomed = await world("p8c-doom");
    for (const x of [keep, doomed]) {
      const { bill } = await openBill(x, "Last table");
      await recordPayment(x.T.ownerCtx, bill.id, {
        method: "cash",
        amountPaise: bill.duePaise,
        idempotencyKey: `del-pay-${x.T.orgId}`,
      });
    }
    await setHandle(doomed.T.ownerCtx, `doomed-${Date.now().toString(36)}`);

    await requestTenantDeletion(doomed.T.ownerCtx, {
      reason: "Closing the business for good",
      confirmedName: "Restaurant p8c-doom",
    });
    // Not due yet: nothing happens.
    expect(await executeDueDeletions()).toMatchObject({ executed: 0 });

    // Cancelling before the date keeps everything.
    await cancelTenantDeletion(doomed.T.ownerCtx);
    expect((await readOrganization(doomed.T.ownerCtx))?.status).toBe("active");
    await requestTenantDeletion(doomed.T.ownerCtx, {
      reason: "Closing the business for good",
      confirmedName: "Restaurant p8c-doom",
    });

    await harness
      .db()
      .owner.db.update(tenantDeletions)
      .set({ scheduledFor: new Date(Date.now() - 1000) })
      .where(eq(tenantDeletions.organizationId, doomed.T.orgId));
    const result = await executeDueDeletions();
    expect(result).toMatchObject({ executed: 1, failed: 0 });
    expect(await executeDueDeletions()).toMatchObject({ executed: 0 });

    const db = harness.db().owner.db;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, doomed.T.orgId));
    expect(org).toMatchObject({ status: "deleted", name: "Deleted restaurant" });
    expect(await db.select().from(organizationMemberships).where(eq(organizationMemberships.organizationId, doomed.T.orgId))).toHaveLength(0);
    expect(await db.select().from(menuItems).where(eq(menuItems.organizationId, doomed.T.orgId))).toHaveLength(0);
    expect(await db.select().from(handles).where(eq(handles.organizationId, doomed.T.orgId))).toHaveLength(0);
    // Financial records stay.
    expect((await db.select().from(bills).where(eq(bills.organizationId, doomed.T.orgId))).length).toBeGreaterThan(0);
    expect((await db.select().from(payments).where(eq(payments.organizationId, doomed.T.orgId))).length).toBeGreaterThan(0);
    // Guests are scrubbed.
    const people = await db.select().from(sessionParticipants).where(eq(sessionParticipants.organizationId, doomed.T.orgId));
    expect(people.length).toBeGreaterThan(0);
    expect(people.every((p) => p.displayName === "Guest" && p.phoneEncrypted === "")).toBe(true);
    const requests = await db.select().from(tenantDeletions).where(eq(tenantDeletions.organizationId, doomed.T.orgId));
    // The first request was cancelled, the second ran.
    expect(requests.map((r) => r.status).sort()).toEqual(["cancelled", "executed"]);

    // The other restaurant is untouched.
    const [other] = await db.select().from(organizations).where(eq(organizations.id, keep.T.orgId));
    expect(other?.status).toBe("active");
    expect((await db.select().from(menuItems).where(eq(menuItems.organizationId, keep.T.orgId))).length).toBeGreaterThan(0);
    expect((await db.select().from(sessionParticipants).where(eq(sessionParticipants.organizationId, keep.T.orgId)))[0]?.displayName).toBe("Guest Person");
  }, 240_000);

  it("keeps a suspended restaurant suspended when its deletion is cancelled", async () => {
    const w = await world("p8c-susdel");
    await getTenantSubscription(w.T.ownerCtx);
    await suspendTenant(admin.id, w.T.orgId, {
      reason: "Payment dispute under review now",
      confirmedName: "Restaurant p8c-susdel",
    });
    await requestTenantDeletion(w.T.ownerCtx, {
      reason: "Thinking of closing for good",
      confirmedName: "Restaurant p8c-susdel",
    });
    expect((await readOrganization(w.T.ownerCtx))?.status).toBe("pending_deletion");
    await cancelTenantDeletion(w.T.ownerCtx);
    expect((await readOrganization(w.T.ownerCtx))?.status).toBe("suspended");
  });
});

describe("Online customer payments (Tech_8.4)", () => {
  let w: World;
  beforeAll(async () => {
    w = await world("p8c-pay");
    await getTenantSubscription(w.T.ownerCtx);
  }, 120_000);

  it("is off until the restaurant has it switched on", async () => {
    const { bill } = await openBill(w, "Pay-off");
    await expect(createPayLink(w.T.ownerCtx, bill.id)).rejects.toMatchObject({ code: "rule_violation" });
    await setFeatureFlagOverride(admin.id, w.T.orgId, "online_payments_upi", true);
    const link = await createPayLink(w.T.ownerCtx, bill.id);
    expect(link.url).toContain("/pay/");
  });

  it("records a payment only from a verified webhook, once, and closes the table", async () => {
    const { bill, sessionId } = await openBill(w, "Pay-1");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;

    const page = await getPayPage(token);
    expect(page).toMatchObject({ status: "payable", online: true, duePaise: bill.duePaise });
    expect(await getPayPage("garbage")).toBeNull();

    const a1 = await startOnlinePayment(token);
    const a2 = await startOnlinePayment(token);
    expect(a2.attemptId).toBe(a1.attemptId); // reused, not a second attempt

    // A declined payment leaves the bill unpaid and the guest can try again.
    expect(await simulateGatewayPayment(token, "failure")).toMatchObject({ outcome: "failed" });
    let [b] = await harness.db().owner.db.select().from(bills).where(eq(bills.id, bill.id));
    expect(b?.status).not.toBe("paid");
    const retry = await startOnlinePayment(token);
    expect(retry.attemptId).not.toBe(a1.attemptId);

    // Success: recorded by the webhook path.
    const result = await simulateGatewayPayment(token, "success");
    expect(result).toMatchObject({ outcome: "recorded" });
    [b] = await harness.db().owner.db.select().from(bills).where(eq(bills.id, bill.id));
    expect(b?.status).toBe("paid");
    expect(b?.invoiceNumber).toMatch(/^INV\/B\d+\/\d{4}-\d{2}\/\d{5}$/);
    const pay = await harness.db().owner.db.select().from(payments).where(eq(payments.billId, bill.id));
    expect(pay).toHaveLength(1);
    expect(pay[0]).toMatchObject({ method: "online", amountPaise: bill.duePaise });
    const board = await getTableBoard(w.T.ownerCtx, w.T.branchId);
    expect(board.find((t) => t.sessionId === sessionId)).toBeUndefined();
    expect(await getPayPage(token)).toMatchObject({ status: "paid" });
  });

  it("refuses a webhook with a bad signature and ignores a replay", async () => {
    const { bill } = await openBill(w, "Pay-2");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;
    const attempt = await startOnlinePayment(token);

    const body = {
      id: "evt_pay_replay",
      type: "payment.captured",
      providerOrderId: attempt.providerOrderId,
      providerPaymentId: "gw_pay_replay",
      amountPaise: attempt.amountPaise,
    };
    const raw = JSON.stringify(body);
    await expect(handlePaymentWebhook(raw, "deadbeef")).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(handlePaymentWebhook(raw, null)).rejects.toMatchObject({ code: "unauthenticated" });
    // A billing-webhook secret does not sign a payment webhook.
    await expect(handlePaymentWebhook(raw, createHmac("sha256", BILLING_SECRET).update(raw).digest("hex"))).rejects.toMatchObject({ code: "unauthenticated" });

    const sig = createHmac("sha256", PAYMENT_SECRET).update(raw).digest("hex");
    expect(await handlePaymentWebhook(raw, sig)).toMatchObject({ outcome: "recorded" });
    expect(await handlePaymentWebhook(raw, sig)).toMatchObject({ outcome: "duplicate" });
    // Even with a new event id for the same payment, only one payment row exists.
    const again = JSON.stringify({ ...body, id: "evt_pay_replay_2" });
    await handlePaymentWebhook(again, createHmac("sha256", PAYMENT_SECRET).update(again).digest("hex"));
    expect(await harness.db().owner.db.select().from(payments).where(eq(payments.billId, bill.id))).toHaveLength(1);
  });

  it("flags an amount that does not match as a payment to refund, instead of recording it", async () => {
    const { bill } = await openBill(w, "Pay-3");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;
    const attempt = await startOnlinePayment(token);
    const raw = JSON.stringify({
      id: "evt_pay_mismatch",
      type: "payment.captured",
      providerOrderId: attempt.providerOrderId,
      providerPaymentId: "gw_pay_mismatch",
      amountPaise: attempt.amountPaise - 100,
    });
    expect(await handlePaymentWebhook(raw, createHmac("sha256", PAYMENT_SECRET).update(raw).digest("hex"))).toMatchObject({ outcome: "refund_needed" });
    const [row] = await harness.db().owner.db.select().from(onlinePaymentAttempts).where(eq(onlinePaymentAttempts.id, attempt.attemptId));
    expect(row?.status).toBe("refund_needed");
    expect(row?.failureReason).toMatch(/did not match/);
    expect(await harness.db().owner.db.select().from(payments).where(eq(payments.billId, bill.id))).toHaveLength(0);
  });

  it("refunds an online payment through the gateway as well", async () => {
    const { bill } = await openBill(w, "Pay-4");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;
    await startOnlinePayment(token);
    await simulateGatewayPayment(token, "success");
    const [pay] = await harness.db().owner.db.select().from(payments).where(eq(payments.billId, bill.id));
    await issueRefund(w.T.ownerCtx, bill.id, { paymentId: pay!.id, amountPaise: 5_000, reason: "Dish was cold" });
    const [refund] = await harness.db().owner.db.select().from(refunds).where(eq(refunds.billId, bill.id));
    expect(refund?.notes).toMatch(/Gateway refund rfnd_/);
    await expect(
      issueRefund(w.T.ownerCtx, bill.id, { paymentId: pay!.id, amountPaise: pay!.amountPaise + 1, reason: "Too much" }),
    ).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("records an online payment as the system, not as a person (#60)", async () => {
    const { bill } = await openBill(w, "Pay-5");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;
    await startOnlinePayment(token);
    await simulateGatewayPayment(token, "success");
    const [pay] = await harness.db().owner.db.select().from(payments).where(eq(payments.billId, bill.id));
    expect(pay?.method).toBe("online");
    expect(pay?.recordedById).toBeNull();
  });

  it("will not make a pay link or start a payment while an order waits for confirmation (#54)", async () => {
    const { bill, table } = await openBill(w, "Pay-6");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;

    await order(w, table); // a second order, left unconfirmed
    await expect(createPayLink(w.T.ownerCtx, bill.id)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(startOnlinePayment(token)).rejects.toMatchObject({ code: "rule_violation" });
    expect(await getPayPage(token)).toMatchObject({ status: "unavailable" });
    const attempts = await harness.db().owner.db.select().from(onlinePaymentAttempts).where(eq(onlinePaymentAttempts.billId, bill.id));
    expect(attempts).toHaveLength(0);
  });

  it("makes a link for an out-of-date bill useless, and a new link is for the new total (#54, #61)", async () => {
    const { bill, table } = await openBill(w, "Pay-7");
    const oldToken = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;

    const second = await order(w, table);
    await confirmOrder(w.T.ownerCtx, second.order.id); // the bill now has to include it
    await expect(startOnlinePayment(oldToken)).rejects.toMatchObject({ code: "rule_violation" });

    const newToken = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;
    const attempt = await startOnlinePayment(newToken);
    expect(attempt.amountPaise).toBeGreaterThan(bill.duePaise); // both orders are on it now
  });

  it("turns a payment it cannot record into a refund task with an alert (#54)", async () => {
    const { bill, table } = await openBill(w, "Pay-8");
    const token = (await createPayLink(w.T.ownerCtx, bill.id)).url.split("/pay/")[1]!;
    const attempt = await startOnlinePayment(token);

    // The guest is paying while someone at the table orders again; that order is waiting for the restaurant.
    await order(w, table);

    const raw = JSON.stringify({
      id: "evt_pay_pending",
      type: "payment.captured",
      providerOrderId: attempt.providerOrderId,
      providerPaymentId: "gw_pay_pending",
      amountPaise: attempt.amountPaise,
    });
    const sig = createHmac("sha256", PAYMENT_SECRET).update(raw).digest("hex");
    expect(await handlePaymentWebhook(raw, sig)).toMatchObject({ outcome: "refund_needed" });

    const [row] = await harness.db().owner.db.select().from(onlinePaymentAttempts).where(eq(onlinePaymentAttempts.id, attempt.attemptId));
    expect(row?.status).toBe("refund_needed");
    expect(row?.providerPaymentId).toBe("gw_pay_pending");
    expect(row?.failureReason).toMatch(/waiting for confirmation/);
    expect(await harness.db().owner.db.select().from(payments).where(eq(payments.billId, bill.id))).toHaveLength(0);

    // The owners are told: an event for the email, and a line in the audit trail.
    const events = await harness.db().owner.db.select().from(outboxEvents).where(eq(outboxEvents.aggregateId, attempt.attemptId));
    expect(events.filter((e) => e.type === "online_payment.refund_needed")).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ billId: bill.id, amountPaise: attempt.amountPaise });

    // The cashier sees it on the bill, and a repeat from the gateway does not raise a second alert.
    const setup = await getOnlinePaymentSetup(w.T.ownerCtx, bill.id);
    expect(setup.attempts.some((a) => a.status === "refund_needed")).toBe(true);
    const again = JSON.stringify({ ...JSON.parse(raw), id: "evt_pay_pending_2" });
    await handlePaymentWebhook(again, createHmac("sha256", PAYMENT_SECRET).update(again).digest("hex"));
    const after = await harness.db().owner.db.select().from(outboxEvents).where(eq(outboxEvents.aggregateId, attempt.attemptId));
    expect(after.filter((e) => e.type === "online_payment.refund_needed")).toHaveLength(1);
  });
});

describe("Business dates and invoice numbers (Tech_7.1.3, Tech_6.6.2)", () => {
  it("uses the outlet's business day, with its 04:00 cut-off, not the server's UTC date", async () => {
    const w = await world("p8c-date");
    await withScope({ orgId: w.T.orgId, branchIds: "*" }, async (tx) => {
      // 01:00 India time on the 23rd belongs to the 22nd business day (cut-off 04:00).
      expect(await currentBusinessDate(tx, w.T.branchId, new Date("2026-10-22T19:30:00Z"))).toBe("2026-10-22");
      // 05:00 India time on the 23rd belongs to the 23rd.
      expect(await currentBusinessDate(tx, w.T.branchId, new Date("2026-10-22T23:30:00Z"))).toBe("2026-10-23");
    });
    expect(getFinancialYear("2027-03-31")).toBe("2026-27");
    expect(getFinancialYear("2027-04-01")).toBe("2027-28");
  });

  it("numbers invoices per outlet with an outlet code, gaplessly, even for two payments at once", async () => {
    const w = await world("p8c-inv");
    const at = new Date("2027-04-01T05:00:00+05:30"); // first day of the new financial year
    const run = (branchId: string, when = at) =>
      withScope({ orgId: w.T.orgId, userId: w.T.owner.id, branchIds: "*" }, (tx) =>
        nextInvoiceNumber(tx, branchId, w.T.orgId, when),
      );

    // Two payments arriving together for the first invoice of the year: both must succeed.
    const [x, y] = await Promise.all([run(w.T.branchId), run(w.T.branchId)]);
    expect([x.sequence, y.sequence].sort()).toEqual([1, 2]);
    expect(x.invoiceNumber).toMatch(/^B1\/27-28\/0000[12]$/);
    expect(x.invoiceDate).toBe("2027-04-01");

    // The other outlet gets its own code, so the two never print the same number.
    const other = await run(w.T.secondBranchId);
    expect(other.invoiceNumber).toBe("B2/27-28/00001");

    // 02:00 on 1 April is still the previous business day, so still the previous financial year.
    const late = await run(w.T.branchId, new Date("2027-04-01T02:00:00+05:30"));
    expect(late.financialYear).toBe("2026-27");
    expect(late.invoiceNumber).toBe("B1/26-27/00001");
  });

  it("keeps each outlet's invoice code when outlets are archived or reordered, so later numbers stay unique (issue #62)", async () => {
    const w = await world("p8c-inv-stable");
    const at = new Date("2027-04-01T05:00:00+05:30");
    const scope = { orgId: w.T.orgId, userId: w.T.owner.id, branchIds: "*" } as const;
    const run = (branchId: string) => withScope(scope, (tx) => nextInvoiceNumber(tx, branchId, w.T.orgId, at));
    const codeOf = (branchId: string) =>
      withScope(scope, async (tx) => (await tx.select({ c: branches.invoiceCode }).from(branches).where(eq(branches.id, branchId)))[0]?.c);

    expect(await codeOf(w.T.branchId)).toBe("B1");
    expect(await codeOf(w.T.secondBranchId)).toBe("B2");
    expect((await run(w.T.secondBranchId)).invoiceNumber).toBe("B2/27-28/00001");

    // The first outlet is archived and the order of creation is shuffled. Neither changes a code.
    await withScope(scope, (tx) =>
      tx.update(branches).set({ status: "archived", createdAt: new Date("2099-01-01T00:00:00Z") }).where(eq(branches.id, w.T.branchId)),
    );
    expect(await codeOf(w.T.secondBranchId)).toBe("B2");
    expect((await run(w.T.secondBranchId)).invoiceNumber).toBe("B2/27-28/00002");

    // A new outlet takes the next code and does not reuse the archived outlet's.
    const third = await withScope(scope, (tx) => createBranchRow(tx, { organizationId: w.T.orgId, name: "Third outlet" }));
    expect(await codeOf(third.id)).toBe("B3");
    const numbers = [
      (await run(w.T.branchId)).invoiceNumber,
      (await run(w.T.secondBranchId)).invoiceNumber,
      (await run(third.id)).invoiceNumber,
    ];
    expect(new Set(numbers).size).toBe(3);
    expect(numbers.every((n) => n.length <= 16)).toBe(true);
  });
});

