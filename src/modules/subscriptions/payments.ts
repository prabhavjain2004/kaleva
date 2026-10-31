import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { forSystem, withScope } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { emitEvent } from "@/lib/outbox";
import { formatInZone } from "@/lib/time";
import { canAdminOnly, forTenant, reachableBranchIds, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { organizations } from "@/modules/tenancy/schema";
import {
  loadOrganizationAccess,
  type BranchAccess,
  type ProductAccess,
} from "./access";
import {
  getBillingProvider,
  markWebhookProcessed,
  recordWebhookEvent,
  type NormalisedBillingEvent,
} from "./billing-provider";
import { readBillingConfig, type BillingConfig } from "./config";
import { issueServiceInvoice } from "./invoices";
import {
  addDays,
  applyPromo,
  continueFrom,
  normalisePromoCode,
  quoteLines,
  totalsOf,
  type PromoRule,
  type QuoteLine,
  type QuoteLineInput,
} from "./pricing";
import {
  billingAccounts,
  billingNotices,
  branchEntitlements,
  entitlementEvents,
  mandateEvents,
  mandates,
  planPrices,
  plans,
  promoCodes,
  promoRedemptions,
  subscriptionPaymentLines,
  subscriptionPayments,
  subscriptionRefunds,
  subscriptions,
} from "./schema";
import { dueNotices, mandateCap } from "./notice-rules";
import { syncSubscriptionSummary } from "./summary";

/**
 * Subscription payments, mandates and the daily billing sweep (PRD sections 5, 6, 7, 12).
 *
 * The one rule: a payment becomes access only when a verified provider webhook (or a Super Admin recording an offline payment)
 * says it succeeded, and `applyPaymentSuccess` does that exactly once per payment, in one transaction, under a row lock.
 * A browser returning to a "payment success" page changes nothing.
 */

const systemScope = (orgId: string) => ({ orgId, branchIds: "*" as const, system: true });
const fmt = (d: Date) => formatInZone(d, "Asia/Kolkata", { dateStyle: "medium", timeStyle: "short" });

function assertOwner(ctx: TenantContext): void {
  if (!canAdminOnly(ctx, "subscription.manage")) {
    throw AppError.forbidden("Only the owner can change billing.");
  }
}

function assertAdmin(ctx: TenantContext): void {
  if (ctx.kind !== "admin") throw AppError.forbidden("Only an admin can see billing.");
}

/* ---------- Prices ---------- */

type PriceRow = { planId: string; durationDays: number; pricePaise: number };

async function loadPrices(tx: Tx, productIds: string[]): Promise<PriceRow[]> {
  if (productIds.length === 0) return [];
  const rows = await tx
    .select({ planId: planPrices.planId, durationDays: planPrices.durationDays, pricePaise: planPrices.pricePaise })
    .from(planPrices)
    .where(and(inArray(planPrices.planId, productIds), eq(planPrices.active, true)));
  return rows;
}

function priceOf(rows: PriceRow[], productId: string, durationDays: number): number | null {
  return rows.find((r) => r.planId === productId && r.durationDays === durationDays)?.pricePaise ?? null;
}

/* ---------- Quote ---------- */

export const checkoutInputSchema = z.object({
  lines: z
    .array(
      z.object({
        branchId: z.string().uuid(),
        productSlug: z.string().trim().min(1).max(60),
        durationDays: z.coerce.number().int().min(1).max(3660),
      }),
    )
    .min(1, "Choose at least one thing to pay for.")
    .max(100),
  promoCode: z.string().trim().max(40).optional(),
});
export type CheckoutInput = z.infer<typeof checkoutInputSchema>;

export type QuoteLineView = {
  branchId: string;
  branchName: string;
  productSlug: string;
  productName: string;
  days: number;
  listPricePaise: number;
  discountPaise: number;
  amountPaise: number;
  aligned: boolean;
  newPaidThrough: Date;
};

export type QuoteView = {
  lines: QuoteLineView[];
  listTotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  promo: { code: string; ok: boolean; message: string | null } | null;
};

type Quote = QuoteView & { promoRule: PromoRule | null; rawLines: QuoteLine[] };

function parseCheckout(raw: unknown): CheckoutInput {
  const parsed = checkoutInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw AppError.validation(parsed.error.issues[0]?.message ?? "Check what you chose and try again.");
  }
  return parsed.data;
}

async function lookupPromo(tx: Tx, code: string): Promise<PromoRule | null> {
  const [row] = await tx.select().from(promoCodes).where(eq(promoCodes.code, normalisePromoCode(code))).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    discountType: row.discountType === "amount" ? "amount" : "percent",
    percentBp: row.percentBp,
    amountPaise: row.amountPaise,
    productSlugs: row.productSlugs,
    firstPaymentOnly: row.firstPaymentOnly,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    maxRedemptions: row.maxRedemptions,
    perOrgLimit: row.perOrgLimit,
    active: row.active,
  };
}

/** Prices a checkout from the catalogue on the server. The client only says what it wants, never what it costs. */
async function buildQuote(
  tx: Tx,
  organizationId: string,
  branchFilter: readonly string[] | "*",
  input: CheckoutInput,
  now: Date,
  config: BillingConfig,
): Promise<Quote> {
  const { outlets, products } = await loadOrganizationAccess(tx, organizationId, branchFilter, now);
  const outletById = new Map(outlets.map((o) => [o.branchId, o]));
  const seen = new Set<string>();
  const wanted: { outlet: BranchAccess; productId: string; slug: string; name: string; kind: "core" | "addon"; days: number }[] = [];
  for (const l of input.lines) {
    const outlet = outletById.get(l.branchId);
    if (!outlet) throw AppError.notFound("We could not find that outlet.");
    const product = products.find((p) => p.slug === l.productSlug);
    if (!product || !product.sellable) throw AppError.validation("That product is not available to buy.");
    const key = `${l.branchId}:${product.id}`;
    if (seen.has(key)) throw AppError.validation("Each outlet and product can be chosen once.");
    seen.add(key);
    wanted.push({ outlet, productId: product.id, slug: product.slug, name: product.name, kind: product.kind, days: l.durationDays });
  }
  const prices = await loadPrices(tx, [...new Set(wanted.map((w) => w.productId))]);
  const inputs: QuoteLineInput[] = wanted.map((w) => {
    const unit = priceOf(prices, w.productId, w.days);
    if (unit === null) throw AppError.validation(`${w.name} is not sold for ${w.days} days.`);
    const held = w.kind === "core" ? w.outlet.core : w.outlet.addons.find((a) => a.slug === w.slug) ?? null;
    const coreLive = w.outlet.core && (w.outlet.core.state === "active" || w.outlet.core.state === "trial");
    const renewingCore = wanted.some((x) => x.outlet.branchId === w.outlet.branchId && x.kind === "core");
    if (w.kind === "addon" && !coreLive && !renewingCore) {
      throw AppError.rule(
        `Renew Kaleva POS for ${w.outlet.branchName} first. ${w.name} needs an active subscription.`,
      );
    }
    return {
      branchId: w.outlet.branchId,
      branchName: w.outlet.branchName,
      productId: w.productId,
      productSlug: w.slug,
      productName: w.name,
      kind: w.kind,
      durationDays: w.days,
      unitPricePaise: unit,
      paidThrough: held?.paidThrough ?? null,
      trialEndsAt: held?.trialEndsAt ?? null,
      coreEndsAt: coreLive ? w.outlet.core?.endsAt ?? null : null,
    };
  });
  let lines = quoteLines(inputs, now, config.addonAlignWithCore);

  let promo: QuoteView["promo"] = null;
  let promoRule: PromoRule | null = null;
  const code = input.promoCode ? normalisePromoCode(input.promoCode) : "";
  if (code) {
    promoRule = await lookupPromo(tx, code);
    if (!promoRule) {
      promo = { code, ok: false, message: "This promo code is not valid." };
    } else {
      const [paid] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(subscriptionPayments)
        .where(and(eq(subscriptionPayments.organizationId, organizationId), sql`${subscriptionPayments.appliedAt} is not null`));
      const [mine] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(promoRedemptions)
        .where(and(eq(promoRedemptions.organizationId, organizationId), eq(promoRedemptions.promoCodeId, promoRule.id)));
      // Redemptions by every restaurant: a row-level policy would hide other restaurants' rows, so a system read counts them.
      const total = await forSystem(async (sys) => {
        const [row] = await sys
          .select({ n: sql<number>`count(*)::int` })
          .from(promoRedemptions)
          .where(eq(promoRedemptions.promoCodeId, promoRule!.id));
        return row?.n ?? 0;
      });
      const outcome = applyPromo(lines, promoRule, { paidPayments: paid?.n ?? 0, orgRedemptions: mine?.n ?? 0, totalRedemptions: total }, now);
      if (outcome.ok) {
        lines = outcome.lines;
        promo = { code: promoRule.code, ok: true, message: null };
      } else {
        promo = { code: promoRule.code, ok: false, message: outcome.message };
        promoRule = null;
      }
    }
  }
  const totals = totalsOf(lines);
  return {
    lines: lines.map((l) => ({
      branchId: l.branchId,
      branchName: l.branchName,
      productSlug: l.productSlug,
      productName: l.productName,
      days: l.days,
      listPricePaise: l.listPricePaise,
      discountPaise: l.discountPaise,
      amountPaise: l.amountPaise,
      aligned: l.aligned,
      newPaidThrough: l.newPaidThrough,
    })),
    ...totals,
    promo,
    promoRule: promo?.ok ? promoRule : null,
    rawLines: lines,
  };
}

/** What a checkout would cost, shown before the owner pays. Nothing is saved. */
export const quoteCheckout = defineService(
  "subscriptions.quoteCheckout",
  async (ctx: TenantContext, raw: unknown): Promise<QuoteView> => {
    assertAdmin(ctx);
    const input = parseCheckout(raw);
    const now = new Date();
    return forTenant(ctx, async (tx) => {
      const config = await readBillingConfig(tx);
      const quote = await buildQuote(tx, ctx.orgId, reachableBranchIds(ctx), input, now, config);
      const { promoRule: _p, rawLines: _r, ...view } = quote;
      return view;
    });
  },
);

/* ---------- Notices ---------- */

/** Sends a notice once per key. Returns false when it was already sent. */
export async function sendBillingNotice(
  tx: Tx,
  organizationId: string,
  kind: string,
  dedupeKey: string,
  deadline?: Date | null,
): Promise<boolean> {
  const inserted = await tx
    .insert(billingNotices)
    .values({ organizationId, dedupeKey, kind })
    .onConflictDoNothing()
    .returning({ id: billingNotices.id });
  if (!inserted[0]) return false;
  await emitEvent(tx, {
    organizationId,
    type: "subscription.notice",
    aggregateType: "subscription",
    aggregateId: organizationId,
    payload: { kind, deadline: deadline ? fmt(deadline) : undefined },
    dedupeKey: `bill-notice:${organizationId}:${dedupeKey}`,
  });
  return true;
}

/** The soonest payment deadline across the outlets that are in their payment window, if any. */
export function paymentDeadline(outlets: BranchAccess[]): Date | null {
  const dates = outlets
    .map((o) => (o.core?.state === "grace" ? o.core.graceEndsAt : null))
    .filter((d): d is Date => d !== null);
  return dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
}

async function recordEntitlementEvent(
  tx: Tx,
  organizationId: string,
  branchId: string,
  productSlug: string,
  type: (typeof entitlementEvents.$inferInsert)["type"],
  detail: string,
  paymentId: string | null,
  actorType = "system",
): Promise<void> {
  await tx.insert(entitlementEvents).values({ organizationId, branchId, productSlug, type, detail, paymentId, actorType });
}

/* ---------- Applying a payment (once) ---------- */

export type ApplyOutcome = "applied" | "duplicate" | "rejected" | "ignored";

/**
 * Turns a succeeded payment into paid time. The payment row is locked, `applied_at` is checked first, and the outlets'
 * paid-through dates, the invoice, the promo redemption, the history and the notice are all written in the caller's one
 * transaction, so a repeated webhook finds `applied_at` set and changes nothing. The amount the provider reports must equal
 * the amount Kaleva asked for, or the payment is rejected and no time is added.
 *
 * Runs in a system-scoped transaction for the payment's restaurant.
 */
export async function applyPaymentSuccess(
  tx: Tx,
  paymentId: string,
  input: { organizationId: string; providerPaymentId: string | null; amountPaise: number; actor: { type: "system" | "platform"; id?: string } },
): Promise<ApplyOutcome> {
  const [pay] = await tx
    .select()
    .from(subscriptionPayments)
    .where(and(eq(subscriptionPayments.id, paymentId), eq(subscriptionPayments.organizationId, input.organizationId)))
    .for("update");
  if (!pay) return "ignored";
  if (pay.appliedAt) return "duplicate";
  if (input.amountPaise !== pay.totalPaise) {
    await tx
      .update(subscriptionPayments)
      .set({ status: "failed", failureReason: "The amount paid did not match the amount asked for.", updatedAt: new Date() })
      .where(eq(subscriptionPayments.id, pay.id));
    await audit(tx, {
      organizationId: pay.organizationId,
      actor: input.actor,
      action: "billing.payment_failed",
      entity: { type: "subscription_payment", id: pay.id },
      after: { expectedPaise: pay.totalPaise, receivedPaise: input.amountPaise },
    });
    return "rejected";
  }

  const now = new Date();
  const config = await readBillingConfig(tx);
  const lines = await tx
    .select()
    .from(subscriptionPaymentLines)
    .where(eq(subscriptionPaymentLines.paymentId, pay.id))
    .orderBy(asc(subscriptionPaymentLines.createdAt));
  const productKinds = await tx.select({ id: plans.id, kind: plans.kind }).from(plans).where(inArray(plans.id, [...new Set(lines.map((l) => l.productId))]));
  const kindOf = new Map(productKinds.map((p) => [p.id, p.kind]));
  // Core first, so add-on lines in the same payment see the new core period.
  const ordered = [...lines].sort((a, b) => (kindOf.get(a.productId) === "core" ? 0 : 1) - (kindOf.get(b.productId) === "core" ? 0 : 1));

  const coreEndByBranch = new Map<string, Date>();
  for (const line of ordered) {
    await tx
      .insert(branchEntitlements)
      .values({ organizationId: pay.organizationId, branchId: line.branchId, productId: line.productId, source: "paid" })
      .onConflictDoNothing();
    const [ent] = await tx
      .select()
      .from(branchEntitlements)
      .where(and(eq(branchEntitlements.branchId, line.branchId), eq(branchEntitlements.productId, line.productId)))
      .for("update");
    if (!ent) continue;
    const start = continueFrom(now, ent.paidThrough, ent.trialEndsAt);
    const isCore = kindOf.get(line.productId) === "core";
    // A lined-up add-on finishes with the core subscription: the one bought in this payment, or the end it was quoted against.
    const alignedTo = !isCore && line.periodEnd ? (coreEndByBranch.get(line.branchId) ?? line.periodEnd) : null;
    const end = alignedTo && alignedTo > start ? alignedTo : addDays(start, line.days);
    if (isCore) coreEndByBranch.set(line.branchId, end);
    const wasLive = Boolean(ent.paidThrough && ent.paidThrough > now);
    await tx
      .update(branchEntitlements)
      .set({ paidThrough: end, source: "paid", cancelledAt: null, updatedAt: now })
      .where(eq(branchEntitlements.id, ent.id));
    await tx
      .update(subscriptionPaymentLines)
      .set({ periodStart: start, periodEnd: end })
      .where(eq(subscriptionPaymentLines.id, line.id));
    await recordEntitlementEvent(
      tx,
      pay.organizationId,
      line.branchId,
      line.productSlug,
      wasLive ? "renewed" : "activated",
      `Paid through ${end.toISOString()}`,
      pay.id,
      input.actor.type,
    );
  }

  if (pay.promoCodeId) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`promo:${pay.promoCodeId}`}))`);
    await tx
      .insert(promoRedemptions)
      .values({ organizationId: pay.organizationId, promoCodeId: pay.promoCodeId, paymentId: pay.id, discountPaise: pay.discountPaise })
      .onConflictDoNothing();
  }

  const refreshed = await tx.select().from(subscriptionPaymentLines).where(eq(subscriptionPaymentLines.paymentId, pay.id));
  const periodStart = refreshed.map((l) => l.periodStart).filter((d): d is Date => d !== null).reduce<Date>((a, d) => (d < a ? d : a), now);
  const periodEnd = refreshed.map((l) => l.periodEnd).filter((d): d is Date => d !== null).reduce<Date>((a, d) => (d > a ? d : a), now);
  let invoiceId: string | null = null;
  if (pay.totalPaise > 0) {
    const names = [...new Set(refreshed.map((l) => l.productName))].join(" and ");
    const outletCount = new Set(refreshed.map((l) => l.branchId)).size;
    const invoice = await issueServiceInvoice(tx, {
      organizationId: pay.organizationId,
      subscriptionId: null,
      description: `${names}, ${outletCount} outlet${outletCount === 1 ? "" : "s"}`,
      totalPaise: pay.totalPaise,
      periodStart,
      periodEnd,
      providerPaymentId: pay.id,
      taxRateBp: config.gstRateBp,
    });
    invoiceId = invoice.id;
  }

  await tx
    .update(subscriptionPayments)
    .set({
      status: "succeeded",
      providerPaymentId: input.providerPaymentId ?? pay.providerPaymentId,
      paidAt: now,
      appliedAt: now,
      invoiceId,
      failureReason: null,
      updatedAt: now,
    })
    .where(eq(subscriptionPayments.id, pay.id));

  // A restaurant the old dunning job suspended for non-payment is lifted by a payment. A platform suspension is not.
  const [summaryRow] = await tx
    .select({ suspendedBy: subscriptions.suspendedBy })
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, pay.organizationId))
    .limit(1);
  if (summaryRow?.suspendedBy === "billing") {
    await tx
      .update(subscriptions)
      .set({ suspendedBy: null })
      .where(eq(subscriptions.organizationId, pay.organizationId));
    await tx
      .update(organizations)
      .set({ status: "active", updatedAt: now })
      .where(and(eq(organizations.id, pay.organizationId), eq(organizations.status, "suspended")));
  }
  await syncSubscriptionSummary(tx, pay.organizationId, now);
  await audit(tx, {
    organizationId: pay.organizationId,
    actor: input.actor,
    action: pay.method === "manual" ? "billing.payment_recorded" : "billing.payment_succeeded",
    entity: { type: "subscription_payment", id: pay.id },
    after: { totalPaise: pay.totalPaise, method: pay.method, providerPaymentId: input.providerPaymentId },
  });
  await sendBillingNotice(tx, pay.organizationId, "payment_received", `receipt:${pay.id}`);
  return "applied";
}

async function markPaymentFailed(
  tx: Tx,
  organizationId: string,
  paymentId: string,
  reason: string | null,
): Promise<{ payment: typeof subscriptionPayments.$inferSelect } | null> {
  const [pay] = await tx
    .select()
    .from(subscriptionPayments)
    .where(and(eq(subscriptionPayments.id, paymentId), eq(subscriptionPayments.organizationId, organizationId)))
    .for("update");
  if (!pay || pay.appliedAt || pay.status === "succeeded") return null;
  const [updated] = await tx
    .update(subscriptionPayments)
    .set({ status: "failed", failureReason: reason ?? "The payment did not go through.", updatedAt: new Date() })
    .where(eq(subscriptionPayments.id, pay.id))
    .returning();
  await audit(tx, {
    organizationId,
    actor: { type: "system" },
    action: "billing.payment_failed",
    entity: { type: "subscription_payment", id: pay.id },
    after: { reason },
  });
  return updated ? { payment: updated } : null;
}

/* ---------- Checkout ---------- */

export type CheckoutResult = {
  paymentId: string;
  status: string;
  /** Where to send the owner to pay. Null when nothing is left to pay (a promo covered it). */
  checkoutUrl: string | null;
};

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

/**
 * Starts a payment for the lines the owner chose. Prices come from the catalogue on the server. The same idempotency key
 * returns the same payment, so a double click never makes two. Only the owner can start one.
 */
export const createCheckout = defineService(
  "subscriptions.createCheckout",
  async (ctx: TenantContext, raw: unknown, idempotencyKey: string): Promise<CheckoutResult> => {
    assertOwner(ctx);
    if (!KEY_PATTERN.test(idempotencyKey)) throw AppError.validation("Try again.");
    const input = parseCheckout(raw);
    const provider = getBillingProvider();
    const now = new Date();

    const created = await forTenant(ctx, async (tx) => {
      const [existing] = await tx
        .select()
        .from(subscriptionPayments)
        .where(and(eq(subscriptionPayments.organizationId, ctx.orgId), eq(subscriptionPayments.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existing) return { payment: existing, fresh: false as const };

      const config = await readBillingConfig(tx);
      const quote = await buildQuote(tx, ctx.orgId, reachableBranchIds(ctx), input, now, config);
      if (input.promoCode && quote.promo && !quote.promo.ok) {
        throw AppError.validation(quote.promo.message ?? "This promo code is not valid.", { promoCode: [quote.promo.message ?? ""] });
      }
      if (quote.totalPaise > 0 && !provider.checkoutAvailable()) {
        throw new AppError("unavailable", "Online payment is not available yet. Please contact Kaleva to renew.");
      }
      const [payment] = await tx
        .insert(subscriptionPayments)
        .values({
          organizationId: ctx.orgId,
          provider: quote.totalPaise > 0 ? provider.name : "promo",
          method: "upi",
          status: "created",
          idempotencyKey,
          listTotalPaise: quote.listTotalPaise,
          discountPaise: quote.discountPaise,
          totalPaise: quote.totalPaise,
          promoCodeId: quote.promoRule?.id ?? null,
          promoCode: quote.promoRule?.code ?? null,
          createdByUserId: ctx.userId,
        })
        .returning();
      if (!payment) throw new Error("Payment insert returned no row");
      await tx.insert(subscriptionPaymentLines).values(
        quote.rawLines.map((l) => ({
          organizationId: ctx.orgId,
          paymentId: payment.id,
          branchId: l.branchId,
          productId: l.productId,
          productSlug: l.productSlug,
          productName: l.productName,
          branchName: l.branchName,
          days: l.days,
          listPricePaise: l.listPricePaise,
          discountPaise: l.discountPaise,
          amountPaise: l.amountPaise,
          // A lined-up add-on remembers the core end it must finish with.
          periodEnd: l.alignedEnd,
        })),
      );
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "billing.checkout_created",
        entity: { type: "subscription_payment", id: payment.id },
        after: { totalPaise: quote.totalPaise, discountPaise: quote.discountPaise, promo: quote.promoRule?.code ?? null },
      });
      return { payment, fresh: true as const };
    });

    const payment = created.payment;
    if (!created.fresh) {
      return { paymentId: payment.id, status: payment.status, checkoutUrl: null };
    }
    if (payment.totalPaise === 0) {
      await withScope(systemScope(ctx.orgId), (tx) =>
        applyPaymentSuccess(tx, payment.id, { organizationId: ctx.orgId, providerPaymentId: null, amountPaise: 0, actor: { type: "system" } }),
      );
      return { paymentId: payment.id, status: "succeeded", checkoutUrl: null };
    }
    try {
      const order = await provider.createPaymentOrder({
        paymentId: payment.id,
        organizationId: ctx.orgId,
        amountPaise: payment.totalPaise,
        description: "Kaleva subscription",
        customerEmail: null,
      });
      await forTenant(ctx, (tx) =>
        tx
          .update(subscriptionPayments)
          .set({ providerOrderId: order.providerOrderId, status: "pending", updatedAt: new Date() })
          .where(eq(subscriptionPayments.id, payment.id)),
      );
      return { paymentId: payment.id, status: "pending", checkoutUrl: order.checkoutUrl };
    } catch (error) {
      await withScope(systemScope(ctx.orgId), (tx) => markPaymentFailed(tx, ctx.orgId, payment.id, "Could not start the payment."));
      throw error;
    }
  },
);

/* ---------- Webhooks ---------- */

async function applyEvent(event: NormalisedBillingEvent): Promise<"applied" | "ignored"> {
  return withScope(systemScope(event.organizationId), async (tx) => {
    switch (event.type) {
      case "payment.succeeded": {
        const outcome = await applyPaymentSuccess(tx, event.paymentId, {
          organizationId: event.organizationId,
          providerPaymentId: event.providerPaymentId,
          amountPaise: event.amountPaise,
          actor: { type: "system" },
        });
        return outcome === "applied" || outcome === "duplicate" ? "applied" : "ignored";
      }
      case "payment.failed": {
        const failed = await markPaymentFailed(tx, event.organizationId, event.paymentId, event.reason);
        if (failed?.payment.method === "autopay" && failed.payment.mandateId) {
          await recordAutopayFailure(tx, event.organizationId, failed.payment.mandateId, event.reason);
        }
        return failed ? "applied" : "ignored";
      }
      case "mandate.charge_failed": {
        if (event.paymentId) await markPaymentFailed(tx, event.organizationId, event.paymentId, event.reason);
        await recordAutopayFailure(tx, event.organizationId, event.mandateId, event.reason);
        return "applied";
      }
      case "payment.refunded": {
        const [pay] = await tx
          .select()
          .from(subscriptionPayments)
          .where(and(eq(subscriptionPayments.id, event.paymentId), eq(subscriptionPayments.organizationId, event.organizationId)))
          .for("update");
        if (!pay) return "ignored";
        await recordRefundRow(tx, pay, { amountPaise: event.amountPaise, reason: "Refunded by the payment provider", providerRefundId: event.providerRefundId, actor: { type: "system" }, revokeAccess: false });
        return "applied";
      }
      case "mandate.authorised": {
        const [m] = await tx
          .select()
          .from(mandates)
          .where(and(eq(mandates.id, event.mandateId), eq(mandates.organizationId, event.organizationId)))
          .for("update");
        if (!m || m.status !== "pending") return "ignored";
        const now = new Date();
        await tx
          .update(mandates)
          .set({ status: "active", providerMandateId: event.providerMandateId, authorisedAt: now, updatedAt: now })
          .where(eq(mandates.id, m.id));
        await tx.insert(mandateEvents).values({ organizationId: m.organizationId, mandateId: m.id, type: "authorised", detail: "The owner approved UPI AutoPay." });
        await setPreference(tx, m.organizationId, "autopay");
        await audit(tx, {
          organizationId: m.organizationId,
          actor: { type: "system" },
          action: "mandate.authorised",
          entity: { type: "mandate", id: m.id },
        });
        await sendBillingNotice(tx, m.organizationId, "autopay_active", `autopay-active:${m.id}`);
        return "applied";
      }
      case "mandate.cancelled": {
        const [m] = await tx
          .select()
          .from(mandates)
          .where(and(eq(mandates.id, event.mandateId), eq(mandates.organizationId, event.organizationId)))
          .for("update");
        if (!m || m.status === "cancelled") return "ignored";
        await closeMandate(tx, m, event.reason ?? "Cancelled at the provider", { type: "system" });
        return "applied";
      }
    }
  });
}

export type WebhookResult =
  | { outcome: "applied" | "ignored" | "duplicate"; eventId: string }
  | { outcome: "unparsed" };

/**
 * Receives one billing webhook (Tech_8.3.2). The caller passes the raw body and the signature header. Verifies the signature
 * first, records the event once per provider and event id, applies it, and marks it processed. A repeated delivery of a
 * processed event changes nothing; one that failed earlier is applied again.
 */
export const handleBillingWebhook = defineService(
  "subscriptions.handleBillingWebhook",
  async (rawBody: string, signature: string | null): Promise<WebhookResult> => {
    const secret = serverEnv().BILLING_WEBHOOK_SECRET;
    if (!secret) throw new AppError("unavailable", "Billing webhooks are not configured.");
    const provider = getBillingProvider();
    if (!signature || !provider.verifyWebhookSignature(rawBody, signature, secret)) {
      throw AppError.unauthenticated("The signature is not valid.");
    }
    const event = provider.parseWebhook(rawBody);
    if (!event) return { outcome: "unparsed" };

    const recorded = await forSystem((tx) =>
      recordWebhookEvent(tx, { provider: provider.name, eventId: event.id, eventType: event.type, payload: rawBody }),
    );
    if (recorded.status === "processed") return { outcome: "duplicate", eventId: event.id };

    try {
      const outcome = await applyEvent(event);
      await forSystem((tx) => markWebhookProcessed(tx, recorded.id));
      return { outcome, eventId: event.id };
    } catch (error) {
      await forSystem((tx) =>
        markWebhookProcessed(tx, recorded.id, error instanceof Error ? error.message.slice(0, 500) : "failed"),
      ).catch(() => undefined);
      throw error;
    }
  },
  { tenantScoped: false },
);

/* ---------- Refunds ---------- */

export async function recordRefundRow(
  tx: Tx,
  pay: typeof subscriptionPayments.$inferSelect,
  input: {
    amountPaise: number;
    reason: string;
    providerRefundId: string | null;
    actor: { type: "system" | "platform"; id?: string };
    revokeAccess: boolean;
  },
): Promise<"recorded" | "duplicate"> {
  if (input.amountPaise <= 0) throw AppError.validation("Enter an amount above zero.");
  if (pay.refundedPaise + input.amountPaise > pay.totalPaise) {
    throw AppError.rule("A refund cannot be more than what was paid.");
  }
  const inserted = await tx
    .insert(subscriptionRefunds)
    .values({
      organizationId: pay.organizationId,
      paymentId: pay.id,
      amountPaise: input.amountPaise,
      reason: input.reason,
      providerRefundId: input.providerRefundId,
    })
    .onConflictDoNothing()
    .returning({ id: subscriptionRefunds.id });
  if (!inserted[0]) return "duplicate";
  const refunded = pay.refundedPaise + input.amountPaise;
  await tx
    .update(subscriptionPayments)
    .set({ refundedPaise: refunded, status: refunded >= pay.totalPaise ? "refunded" : "partially_refunded", updatedAt: new Date() })
    .where(eq(subscriptionPayments.id, pay.id));
  if (input.revokeAccess) {
    const now = new Date();
    const lines = await tx.select().from(subscriptionPaymentLines).where(eq(subscriptionPaymentLines.paymentId, pay.id));
    for (const line of lines) {
      const [ent] = await tx
        .select()
        .from(branchEntitlements)
        .where(and(eq(branchEntitlements.branchId, line.branchId), eq(branchEntitlements.productId, line.productId)))
        .for("update");
      if (!ent?.paidThrough) continue;
      const reduced = new Date(Math.max(now.getTime(), ent.paidThrough.getTime() - line.days * 24 * 60 * 60 * 1000));
      await tx.update(branchEntitlements).set({ paidThrough: reduced, updatedAt: now }).where(eq(branchEntitlements.id, ent.id));
      await recordEntitlementEvent(tx, pay.organizationId, line.branchId, line.productSlug, "refunded", `Paid through ${reduced.toISOString()}`, pay.id, input.actor.type);
    }
    await syncSubscriptionSummary(tx, pay.organizationId, now);
  }
  await audit(tx, {
    organizationId: pay.organizationId,
    actor: input.actor,
    action: "billing.payment_refunded",
    entity: { type: "subscription_payment", id: pay.id },
    reason: input.reason,
    after: { amountPaise: input.amountPaise, revokeAccess: input.revokeAccess },
  });
  return "recorded";
}

/* ---------- Payment preference and AutoPay (PRD section 5) ---------- */

async function setPreference(tx: Tx, organizationId: string, preference: "prepaid" | "autopay"): Promise<void> {
  await tx
    .insert(billingAccounts)
    .values({ organizationId, paymentPreference: preference })
    .onConflictDoUpdate({
      target: billingAccounts.organizationId,
      set: { paymentPreference: preference, updatedAt: new Date() },
    });
  await audit(tx, {
    organizationId,
    actor: { type: "system" },
    action: "billing.preference_changed",
    entity: { type: "billing_account", id: organizationId },
    after: { preference },
  });
}

async function closeMandate(
  tx: Tx,
  m: typeof mandates.$inferSelect,
  reason: string,
  actor: { type: "system" | "staff"; id?: string },
): Promise<void> {
  const now = new Date();
  await tx
    .update(mandates)
    .set({ status: "cancelled", cancelledAt: now, cancelReason: reason, updatedAt: now })
    .where(eq(mandates.id, m.id));
  await tx.insert(mandateEvents).values({ organizationId: m.organizationId, mandateId: m.id, type: "cancelled", detail: reason });
  await setPreference(tx, m.organizationId, "prepaid");
  await audit(tx, {
    organizationId: m.organizationId,
    actor,
    action: "mandate.cancelled",
    entity: { type: "mandate", id: m.id },
    reason,
  });
  await sendBillingNotice(tx, m.organizationId, "autopay_cancelled", `autopay-cancelled:${m.id}`);
}

/** A failed collection is not a cancelled mandate: the mandate stays, the failure is recorded and the owner is told to pay by hand. */
async function recordAutopayFailure(tx: Tx, organizationId: string, mandateId: string, reason: string | null): Promise<void> {
  const [m] = await tx
    .select()
    .from(mandates)
    .where(and(eq(mandates.id, mandateId), eq(mandates.organizationId, organizationId)))
    .for("update");
  if (!m) return;
  const now = new Date();
  await tx
    .update(mandates)
    .set({ lastFailureAt: now, lastFailureReason: reason ?? "The collection failed.", updatedAt: now })
    .where(eq(mandates.id, m.id));
  await tx.insert(mandateEvents).values({ organizationId, mandateId: m.id, type: "charge_failed", detail: reason ?? "The collection failed." });
  await audit(tx, {
    organizationId,
    actor: { type: "system" },
    action: "mandate.charge_failed",
    entity: { type: "mandate", id: m.id },
    after: { reason },
  });
  const { outlets } = await loadOrganizationAccess(tx, organizationId, "*", now);
  await sendBillingNotice(tx, organizationId, "autopay_failed", `autopay-failed:${m.id}:${now.toISOString().slice(0, 13)}`, paymentDeadline(outlets));
}

export type MandateView = {
  id: string;
  status: string;
  maxAmountPaise: number;
  authorisedAt: Date | null;
  lastFailureAt: Date | null;
  lastFailureReason: string | null;
};

async function currentMonthlyTotal(tx: Tx, outlets: BranchAccess[]): Promise<number> {
  const slugs = new Set<string>();
  for (const o of outlets) {
    if (o.core) slugs.add(o.core.productId);
    for (const a of o.addons) if (!a.cancelled && (a.state === "active" || a.state === "trial")) slugs.add(a.productId);
  }
  const prices = await loadPrices(tx, [...slugs]);
  let total = 0;
  for (const o of outlets) {
    if (o.core) total += priceOf(prices, o.core.productId, 30) ?? 0;
    for (const a of o.addons) {
      if (!a.cancelled && (a.state === "active" || a.state === "trial")) total += priceOf(prices, a.productId, 30) ?? 0;
    }
  }
  return total;
}

/**
 * Starts UPI AutoPay. Nothing is collected until the owner approves the mandate in their UPI app and the provider confirms
 * it by webhook, so AutoPay is never on without the owner's explicit approval. Returns where to send the owner to approve.
 */
export const startAutopay = defineService(
  "subscriptions.startAutopay",
  async (ctx: TenantContext): Promise<{ mandateId: string; authorisationUrl: string | null }> => {
    assertOwner(ctx);
    const provider = getBillingProvider();
    if (!provider.checkoutAvailable()) {
      throw new AppError("unavailable", "UPI AutoPay is not available yet. You can pay by hand in the meantime.");
    }
    const mandate = await forTenant(ctx, async (tx) => {
      const [live] = await tx
        .select()
        .from(mandates)
        .where(and(eq(mandates.organizationId, ctx.orgId), inArray(mandates.status, ["pending", "active", "paused"])))
        .limit(1);
      if (live) return { row: live, fresh: false as const };
      const { outlets } = await loadOrganizationAccess(tx, ctx.orgId, "*");
      const cap = mandateCap(await currentMonthlyTotal(tx, outlets));
      const [row] = await tx
        .insert(mandates)
        .values({ organizationId: ctx.orgId, provider: provider.name, status: "pending", maxAmountPaise: cap })
        .returning();
      if (!row) throw new Error("Mandate insert returned no row");
      await tx.insert(mandateEvents).values({ organizationId: ctx.orgId, mandateId: row.id, type: "requested", detail: `Up to ${cap} paise per collection.` });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "mandate.requested",
        entity: { type: "mandate", id: row.id },
        after: { maxAmountPaise: cap },
      });
      return { row, fresh: true as const };
    });
    if (!mandate.fresh) {
      return { mandateId: mandate.row.id, authorisationUrl: null };
    }
    try {
      const created = await provider.createMandate({
        mandateId: mandate.row.id,
        organizationId: ctx.orgId,
        maxAmountPaise: mandate.row.maxAmountPaise,
        customerEmail: null,
      });
      await forTenant(ctx, (tx) =>
        tx
          .update(mandates)
          .set({ providerMandateId: created.providerMandateId, updatedAt: new Date() })
          .where(eq(mandates.id, mandate.row.id)),
      );
      return { mandateId: mandate.row.id, authorisationUrl: created.authorisationUrl };
    } catch (error) {
      await forTenant(ctx, (tx) =>
        tx.update(mandates).set({ status: "failed", updatedAt: new Date() }).where(eq(mandates.id, mandate.row.id)),
      );
      throw error;
    }
  },
);

/** Cancels UPI AutoPay. Time already paid for is untouched, and the owner can pay by hand or set AutoPay up again. */
export const cancelAutopay = defineService(
  "subscriptions.cancelAutopay",
  async (ctx: TenantContext): Promise<{ cancelled: boolean }> => {
    assertOwner(ctx);
    const provider = getBillingProvider();
    const [live] = await forTenant(ctx, (tx) =>
      tx
        .select()
        .from(mandates)
        .where(and(eq(mandates.organizationId, ctx.orgId), inArray(mandates.status, ["pending", "active", "paused"])))
        .limit(1),
    );
    if (!live) return { cancelled: false };
    if (live.providerMandateId) {
      await provider.cancelMandate(live.providerMandateId).catch((error) => {
        logger.error("could not cancel the mandate at the provider", {
          mandateId: live.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
    await forTenant(ctx, async (tx) => {
      const [m] = await tx.select().from(mandates).where(eq(mandates.id, live.id)).for("update");
      if (m && m.status !== "cancelled") await closeMandate(tx, m, "The owner cancelled UPI AutoPay.", { type: "staff", id: ctx.userId });
    });
    return { cancelled: true };
  },
);

/* ---------- Add-on switch ---------- */

export const setAddonRenewal = defineService(
  "subscriptions.setAddonRenewal",
  async (ctx: TenantContext, input: { branchId: string; productSlug: string; renew: boolean }): Promise<void> => {
    assertOwner(ctx);
    await forTenant(ctx, async (tx) => {
      const { outlets, products } = await loadOrganizationAccess(tx, ctx.orgId, reachableBranchIds(ctx));
      const outlet = outlets.find((o) => o.branchId === input.branchId);
      if (!outlet) throw AppError.notFound("We could not find that outlet.");
      const product = products.find((p) => p.slug === input.productSlug && p.kind === "addon");
      if (!product) throw AppError.validation("That add-on does not exist.");
      const [ent] = await tx
        .select()
        .from(branchEntitlements)
        .where(and(eq(branchEntitlements.branchId, input.branchId), eq(branchEntitlements.productId, product.id)))
        .for("update");
      if (!ent) throw AppError.rule(`${product.name} is not switched on for this outlet.`);
      await tx
        .update(branchEntitlements)
        .set({ cancelledAt: input.renew ? null : new Date(), updatedAt: new Date() })
        .where(eq(branchEntitlements.id, ent.id));
      await recordEntitlementEvent(
        tx,
        ctx.orgId,
        input.branchId,
        product.slug,
        input.renew ? "reactivated" : "deactivated",
        input.renew ? "Renewal switched back on" : "Renewal switched off. It runs until the paid time ends.",
        null,
        "staff",
      );
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: input.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "entitlement.addon_changed",
        entity: { type: "branch_entitlement", id: ent.id },
        after: { product: product.slug, renew: input.renew },
      });
    });
  },
);

/* ---------- The billing page ---------- */

export type OverviewProduct = ProductAccess & { prices: { durationDays: number; pricePaise: number }[] };

export type BillingOverview = {
  isOwner: boolean;
  outlets: Array<BranchAccess & { corePrices: { durationDays: number; pricePaise: number }[] }>;
  products: { id: string; slug: string; name: string; kind: "core" | "addon"; sellable: boolean; description: string | null; prices: { durationDays: number; pricePaise: number }[] }[];
  config: BillingConfig;
  paymentPreference: "prepaid" | "autopay";
  mandate: MandateView | null;
  /** When the payment window closes, if any outlet is inside it. */
  paymentDeadline: Date | null;
  payments: Array<{
    id: string;
    method: string;
    status: string;
    totalPaise: number;
    discountPaise: number;
    promoCode: string | null;
    createdAt: Date;
    paidAt: Date | null;
    invoiceId: string | null;
    failureReason: string | null;
    lines: { branchName: string; productName: string; days: number; periodEnd: Date | null }[];
  }>;
  providerReady: boolean;
};

export const getBillingOverview = defineService(
  "subscriptions.getBillingOverview",
  async (ctx: TenantContext): Promise<BillingOverview> => {
    assertAdmin(ctx);
    const provider = getBillingProvider();
    return forTenant(ctx, async (tx) => {
      const { outlets, products, config } = await loadOrganizationAccess(tx, ctx.orgId, reachableBranchIds(ctx));
      const productRows = await tx.select().from(plans).where(eq(plans.active, true));
      const prices = await loadPrices(tx, products.map((p) => p.id));
      const pricesFor = (id: string) =>
        prices.filter((p) => p.planId === id).map((p) => ({ durationDays: p.durationDays, pricePaise: p.pricePaise })).sort((a, b) => a.durationDays - b.durationDays);
      const [account] = await tx.select().from(billingAccounts).where(eq(billingAccounts.organizationId, ctx.orgId)).limit(1);
      const [mandate] = await tx
        .select()
        .from(mandates)
        .where(and(eq(mandates.organizationId, ctx.orgId), inArray(mandates.status, ["pending", "active", "paused"])))
        .limit(1);
      const payRows = await tx
        .select()
        .from(subscriptionPayments)
        .where(eq(subscriptionPayments.organizationId, ctx.orgId))
        .orderBy(desc(subscriptionPayments.createdAt))
        .limit(12);
      const lineRows = payRows.length
        ? await tx.select().from(subscriptionPaymentLines).where(inArray(subscriptionPaymentLines.paymentId, payRows.map((p) => p.id)))
        : [];
      const descriptions = new Map(productRows.map((p) => [p.id, p.description]));
      return {
        isOwner: canAdminOnly(ctx, "subscription.manage"),
        outlets: outlets.map((o) => ({ ...o, corePrices: o.core ? pricesFor(o.core.productId) : [] })),
        products: products.map((p) => ({
          id: p.id,
          slug: p.slug,
          name: p.name,
          kind: p.kind,
          sellable: p.sellable,
          description: descriptions.get(p.id) ?? null,
          prices: pricesFor(p.id),
        })),
        config,
        paymentPreference: account?.paymentPreference === "autopay" ? "autopay" : "prepaid",
        mandate: mandate
          ? {
              id: mandate.id,
              status: mandate.status,
              maxAmountPaise: mandate.maxAmountPaise,
              authorisedAt: mandate.authorisedAt,
              lastFailureAt: mandate.lastFailureAt,
              lastFailureReason: mandate.lastFailureReason,
            }
          : null,
        paymentDeadline: paymentDeadline(outlets),
        payments: payRows.map((p) => ({
          id: p.id,
          method: p.method,
          status: p.status,
          totalPaise: p.totalPaise,
          discountPaise: p.discountPaise,
          promoCode: p.promoCode,
          createdAt: p.createdAt,
          paidAt: p.paidAt,
          invoiceId: p.invoiceId,
          failureReason: p.failureReason,
          lines: lineRows
            .filter((l) => l.paymentId === p.id)
            .map((l) => ({ branchName: l.branchName, productName: l.productName, days: l.days, periodEnd: l.periodEnd })),
        })),
        providerReady: provider.checkoutAvailable(),
      };
    });
  },
);

/* ---------- Sandbox (development and preview only) ---------- */

/**
 * Plays the part of the payment provider by sending the same signed webhook a real one would. Refused unless the sandbox is on
 * (`devUiEnabled`) and only for the caller's own payment or mandate, so it can never move money for real.
 */
export const simulateProviderOutcome = defineService(
  "subscriptions.simulateProviderOutcome",
  async (
    ctx: TenantContext,
    input: { kind: "payment" | "mandate"; id: string; outcome: "success" | "failure" },
  ): Promise<WebhookResult> => {
    const { devUiEnabled } = await import("@/lib/flags");
    if (!devUiEnabled(process.env)) throw AppError.notFound("Not found.");
    assertOwner(ctx);
    const secret = serverEnv().BILLING_WEBHOOK_SECRET;
    if (!secret) throw new AppError("unavailable", "Billing webhooks are not configured.");
    const { randomBytes } = await import("node:crypto");
    const { signWebhookBody } = await import("./billing-provider");
    let body: Record<string, unknown>;
    if (input.kind === "payment") {
      const [pay] = await forTenant(ctx, (tx) =>
        tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, input.id)).limit(1),
      );
      if (!pay) throw AppError.notFound("We could not find that payment.");
      body =
        input.outcome === "success"
          ? { type: "payment.succeeded", paymentId: pay.id, providerPaymentId: `pay_${randomBytes(8).toString("hex")}`, amountPaise: pay.totalPaise }
          : { type: "payment.failed", paymentId: pay.id, reason: "Declined in the sandbox" };
    } else {
      const [m] = await forTenant(ctx, (tx) => tx.select().from(mandates).where(eq(mandates.id, input.id)).limit(1));
      if (!m) throw AppError.notFound("We could not find that mandate.");
      body =
        input.outcome === "success"
          ? { type: "mandate.authorised", mandateId: m.id, providerMandateId: m.providerMandateId ?? `mandate_${m.id}` }
          : { type: "mandate.cancelled", mandateId: m.id, reason: "Declined in the sandbox" };
    }
    const raw = JSON.stringify({ id: `evt_${randomBytes(8).toString("hex")}`, organizationId: ctx.orgId, ...body });
    return handleBillingWebhook(raw, signWebhookBody(raw, secret));
  },
);

/* ---------- Background jobs (system scope) ---------- */

export type BillingJobResult = { collections: number; failedCollections: number; notices: number; organisations: number };

/** The first 30-day price of each product, falling back to the shortest duration on offer. */
function collectionDuration(prices: PriceRow[], productId: string): { days: number; price: number } | null {
  const own = prices.filter((p) => p.planId === productId).sort((a, b) => a.durationDays - b.durationDays);
  const thirty = own.find((p) => p.durationDays === 30) ?? own[0];
  return thirty ? { days: thirty.durationDays, price: thirty.pricePaise } : null;
}

async function collectForOrganization(organizationId: string, now: Date): Promise<"none" | "started" | "failed"> {
  const provider = getBillingProvider();
  const prepared = await withScope(systemScope(organizationId), async (tx) => {
    const [m] = await tx
      .select()
      .from(mandates)
      .where(and(eq(mandates.organizationId, organizationId), eq(mandates.status, "active")))
      .limit(1);
    if (!m || !m.providerMandateId) return null;
    const { outlets, config } = await loadOrganizationAccess(tx, organizationId, "*", now);
    const due: { outlet: BranchAccess; core: ProductAccess | null; addons: ProductAccess[] }[] = [];
    for (const o of outlets) {
      const coreDue = o.core !== null && o.core.endsAt !== null && o.core.endsAt <= now;
      const coreLive = o.core !== null && (o.core.state === "active" || o.core.state === "trial");
      const addons = o.addons.filter((a) => !a.cancelled && a.endsAt !== null && a.endsAt <= now && (coreDue || coreLive));
      if (coreDue || addons.length) due.push({ outlet: o, core: coreDue ? o.core : null, addons });
    }
    if (due.length === 0) return null;
    const earliest = new Date(
      Math.min(
        ...due.flatMap((d) => [d.core?.endsAt, ...d.addons.map((a) => a.endsAt)]).filter((x): x is Date => Boolean(x)).map((x) => x.getTime()),
      ),
    );
    const key = `autopay-${m.id}-${earliest.toISOString()}`.slice(0, 80);
    const [dup] = await tx
      .select({ id: subscriptionPayments.id })
      .from(subscriptionPayments)
      .where(and(eq(subscriptionPayments.organizationId, organizationId), eq(subscriptionPayments.idempotencyKey, key)))
      .limit(1);
    if (dup) return null;
    const productIds = [...new Set(due.flatMap((d) => [d.core?.productId, ...d.addons.map((a) => a.productId)]).filter((x): x is string => Boolean(x)))];
    const prices = await loadPrices(tx, productIds);
    const inputs: QuoteLineInput[] = [];
    for (const d of due) {
      const push = (a: ProductAccess, kind: "core" | "addon") => {
        const dur = collectionDuration(prices, a.productId);
        if (!dur) return;
        inputs.push({
          branchId: d.outlet.branchId,
          branchName: d.outlet.branchName,
          productId: a.productId,
          productSlug: a.slug,
          productName: a.name,
          kind,
          durationDays: dur.days,
          unitPricePaise: dur.price,
          paidThrough: a.paidThrough,
          trialEndsAt: a.trialEndsAt,
          coreEndsAt: d.core ? null : d.outlet.core?.endsAt ?? null,
        });
      };
      if (d.core) push(d.core, "core");
      for (const a of d.addons) push(a, "addon");
    }
    const lines = quoteLines(inputs, now, config.addonAlignWithCore);
    const totals = totalsOf(lines);
    if (lines.length === 0 || totals.totalPaise <= 0) return null;
    if (totals.totalPaise > m.maxAmountPaise) {
      await tx.insert(mandateEvents).values({ organizationId, mandateId: m.id, type: "cap_exceeded", detail: `Needs ${totals.totalPaise} paise, the mandate allows ${m.maxAmountPaise}.` });
      await sendBillingNotice(tx, organizationId, "autopay_failed", `autopay-cap:${m.id}:${earliest.toISOString()}`, paymentDeadline(outlets));
      return null;
    }
    const [payment] = await tx
      .insert(subscriptionPayments)
      .values({
        organizationId,
        provider: provider.name,
        method: "autopay",
        status: "pending",
        mandateId: m.id,
        idempotencyKey: key,
        listTotalPaise: totals.listTotalPaise,
        discountPaise: 0,
        totalPaise: totals.totalPaise,
      })
      .onConflictDoNothing()
      .returning();
    if (!payment) return null;
    await tx.insert(subscriptionPaymentLines).values(
      lines.map((l) => ({
        organizationId,
        paymentId: payment.id,
        branchId: l.branchId,
        productId: l.productId,
        productSlug: l.productSlug,
        productName: l.productName,
        branchName: l.branchName,
        days: l.days,
        listPricePaise: l.listPricePaise,
        discountPaise: 0,
        amountPaise: l.amountPaise,
        periodEnd: l.alignedEnd,
      })),
    );
    return { payment, providerMandateId: m.providerMandateId, mandateId: m.id };
  });
  if (!prepared) return "none";
  try {
    await provider.chargeMandate({
      providerMandateId: prepared.providerMandateId,
      paymentId: prepared.payment.id,
      amountPaise: prepared.payment.totalPaise,
    });
    return "started";
  } catch (error) {
    await withScope(systemScope(organizationId), async (tx) => {
      await markPaymentFailed(tx, organizationId, prepared.payment.id, "The collection could not be started.");
      await recordAutopayFailure(tx, organizationId, prepared.mandateId, "The collection could not be started.");
    });
    logger.error("autopay collection failed to start", {
      organizationId,
      error: error instanceof Error ? error.message : String(error),
    });
    return "failed";
  }
}

/**
 * Asks the provider to collect for every restaurant with an approved mandate whose paid time has ended. One collection per
 * due period (an idempotency key), and no retries of our own: retries follow the provider's rules (PRD section 6.4).
 */
export const runAutopayCollections = defineService(
  "subscriptions.runAutopayCollections",
  async (now: Date = new Date()): Promise<{ started: number; failed: number }> => {
    const orgs = await forSystem((tx) =>
      tx.select({ organizationId: mandates.organizationId }).from(mandates).where(eq(mandates.status, "active")).limit(500),
    );
    const out = { started: 0, failed: 0 };
    for (const { organizationId } of orgs) {
      try {
        const r = await collectForOrganization(organizationId, now);
        if (r === "started") out.started += 1;
        if (r === "failed") out.failed += 1;
      } catch (error) {
        logger.error("autopay run failed for a restaurant", { organizationId, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return out;
  },
  { tenantScoped: false },
);

/**
 * The daily sweep: sends each due reminder or warning once, records outlets whose paid time has ended, and keeps the
 * one-row summary in line. Safe to run often or twice at once.
 */
export const runBillingSweep = defineService(
  "subscriptions.runBillingSweep",
  async (now: Date = new Date()): Promise<{ notices: number; organisations: number }> => {
    // Restaurants are listed from their entitlements alone: the organisations table has no system policy.
    const orgs = await forSystem((tx) =>
      tx.selectDistinct({ organizationId: branchEntitlements.organizationId }).from(branchEntitlements).limit(1000),
    );
    let notices = 0;
    for (const { organizationId } of orgs) {
      try {
        await withScope(systemScope(organizationId), async (tx) => {
          const [org] = await tx.select({ status: organizations.status }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
          // A restaurant that is leaving, or already gone, gets no reminders.
          if (!org || org.status === "pending_deletion" || org.status === "deleted") return;
          const { outlets, config } = await loadOrganizationAccess(tx, organizationId, "*", now);
          for (const n of dueNotices(outlets, config, now)) {
            if (await sendBillingNotice(tx, organizationId, n.kind, n.key, n.deadline)) notices += 1;
          }
          await syncSubscriptionSummary(tx, organizationId, now);
        });
      } catch (error) {
        logger.error("billing sweep failed for a restaurant", { organizationId, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { notices, organisations: orgs.length };
  },
  { tenantScoped: false },
);

