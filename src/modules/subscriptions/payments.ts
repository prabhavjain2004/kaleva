import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { forSystem, withScope } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/id";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { idempotencyRecords } from "@/lib/idempotency/schema";
import { emitEvent } from "@/lib/outbox";
import { formatInZone } from "@/lib/time";
import { canAdminOnly, forTenant, reachableBranchIds, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { organizations } from "@/modules/tenancy/schema";
import { setOrganizationStatus } from "@/modules/tenancy";
import {
  loadOrganizationAccess,
  type BranchAccess,
  type ProductAccess,
} from "./access";
import {
  getBillingProvider,
  markWebhookProcessed,
  recordWebhookEvent,
  type BillingProvider,
  type NormalisedBillingEvent,
  type ParsedBillingEvent,
  type WebhookMeta,
} from "./billing-provider";
import { readBillingConfig, type BillingConfig } from "./config";
import { recordEntitlementEvent } from "./events";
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
import { activePlanPrices } from "./prices";
import {
  branchEntitlements,
  plans,
  promoCodes,
  type PaymentLine,
  subscriptionAutopay,
  subscriptionPayments,
  subscriptionRefunds,
  subscriptions,
} from "./schema";
import { dueNotices } from "./notice-rules";
import { syncSubscriptionSummary } from "./summary";

/**
 * Subscription payments and the daily billing sweep (PRD sections 5, 6, 7, 12).
 *
 * The one rule: a payment becomes access only when a verified provider webhook (or a Super Admin recording an offline payment)
 * says it succeeded, and `applyPaymentSuccess` does that exactly once per payment, in one transaction, under a row lock.
 * A browser returning to a "payment success" page changes nothing.
 */

/** A payment line with its dates as real dates (they are stored as ISO text inside the payment). */
type LineView = Omit<PaymentLine, "periodStart" | "periodEnd"> & { periodStart: Date | null; periodEnd: Date | null };
const readLines = (lines: PaymentLine[]): LineView[] =>
  lines.map((l) => ({ ...l, periodStart: l.periodStart ? new Date(l.periodStart) : null, periodEnd: l.periodEnd ? new Date(l.periodEnd) : null }));
const writeLines = (lines: LineView[]): PaymentLine[] =>
  lines.map((l) => ({ ...l, periodStart: l.periodStart?.toISOString() ?? null, periodEnd: l.periodEnd?.toISOString() ?? null }));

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
  const rows = await tx.select({ id: plans.id, prices: plans.prices }).from(plans).where(inArray(plans.id, productIds));
  return rows.flatMap((r) =>
    activePlanPrices(r.prices).map((price) => ({ planId: r.id, durationDays: price.durationDays, pricePaise: price.pricePaise })),
  );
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
      // A redemption is a payment that used the code and was applied. `applied_at` is set once, so a payment counts once.
      const [mine] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(subscriptionPayments)
        .where(
          and(
            eq(subscriptionPayments.organizationId, organizationId),
            eq(subscriptionPayments.promoCodeId, promoRule.id),
            sql`${subscriptionPayments.appliedAt} is not null`,
          ),
        );
      // Redemptions by every restaurant: a row-level policy would hide other restaurants' rows, so a system read counts them.
      const total = await forSystem(async (sys) => {
        const [row] = await sys
          .select({ n: sql<number>`count(*)::int` })
          .from(subscriptionPayments)
          .where(and(eq(subscriptionPayments.promoCodeId, promoRule!.id), sql`${subscriptionPayments.appliedAt} is not null`));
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

/** How long a sent notice is remembered. Every key names a period, so a notice from over a year ago can never come up again. */
const NOTICE_MEMORY_MS = 400 * 24 * 60 * 60 * 1000;

/**
 * Sends a notice once per key. Returns false when it was already sent. "Already sent" is remembered in the idempotency
 * store, under a scope that names the restaurant, so the same key for another restaurant is a different notice.
 */
export async function sendBillingNotice(
  tx: Tx,
  organizationId: string,
  kind: string,
  dedupeKey: string,
  deadline?: Date | null,
): Promise<boolean> {
  const inserted = await tx
    .insert(idempotencyRecords)
    .values({
      scope: `billing_notice:${organizationId}`,
      key: dedupeKey,
      requestHash: kind,
      expiresAt: new Date(Date.now() + NOTICE_MEMORY_MS),
    })
    .onConflictDoNothing()
    .returning({ id: idempotencyRecords.id });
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
  const lines = readLines(pay.lines);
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
    line.periodStart = start;
    line.periodEnd = end;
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

  // The redemption of a promo code is recorded by the update below: `applied_at` is set once, under the lock taken on this payment's
  // row at the top of the function, so a repeated webhook cannot count a code twice.

  const refreshed = lines;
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
      lines: writeLines(lines),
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
    await setOrganizationStatus(tx, pay.organizationId, "active", { onlyFrom: "suspended", now });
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
          lines: quote.rawLines.map((l) => ({
            branchId: l.branchId,
            productId: l.productId,
            productSlug: l.productSlug,
            productName: l.productName,
            branchName: l.branchName,
            days: l.days,
            listPricePaise: l.listPricePaise,
            discountPaise: l.discountPaise,
            amountPaise: l.amountPaise,
            periodStart: null,
            // A lined-up add-on remembers the core end it must finish with.
            periodEnd: l.alignedEnd ? l.alignedEnd.toISOString() : null,
          })),
        })
        .returning();
      if (!payment) throw new Error("Payment insert returned no row");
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

/* ---------- Autopay ---------- */

/** One autopay charge adds this many days. It matches the 30-day period an outlet is paid for. */
export const AUTOPAY_DAYS = 30;

const LIVE_AUTOPAY = ["created", "authenticated", "active", "pending"] as const;

export type AutopayView = {
  id: string;
  status: "authenticated" | "active" | "pending" | "halted";
  amountPaise: number;
  periodDays: number;
  nextChargeAt: Date | null;
  /** The owner switched autopay off. It carries on until the end of the cycle that is already paid for. */
  cancelRequested: boolean;
  chargeCount: number;
  lines: { branchId: string; productSlug: string; branchName: string; productName: string }[];
};

/** The autopay a restaurant has now, if any: approved, charging, retrying after a failure, or given up on by the provider. */
export async function readAutopayView(tx: Tx, organizationId: string): Promise<AutopayView | null> {
  const [row] = await tx
    .select()
    .from(subscriptionAutopay)
    .where(
      and(
        eq(subscriptionAutopay.organizationId, organizationId),
        inArray(subscriptionAutopay.status, ["authenticated", "active", "pending", "halted"]),
      ),
    )
    .orderBy(desc(subscriptionAutopay.createdAt))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    status: row.status as AutopayView["status"],
    amountPaise: row.amountPaise,
    periodDays: row.periodDays,
    nextChargeAt: row.nextChargeAt,
    cancelRequested: row.cancelRequestedAt !== null,
    chargeCount: row.chargeCount,
    lines: row.lines.map((l) => ({ branchId: l.branchId, productSlug: l.productSlug, branchName: l.branchName, productName: l.productName })),
  };
}

/**
 * Sets up autopay for the outlets and products the owner chose. The amount of one charge is the full 30-day price of each line,
 * worked out here from the catalogue. The owner then approves it in the provider's own window; nothing is charged and no time is
 * added until the provider confirms by webhook. Promo codes are for one-time payments only. A restaurant has one autopay at a
 * time: to change what it covers, stop it and set it up again.
 */
export const startAutopay = defineService(
  "subscriptions.startAutopay",
  async (ctx: TenantContext, raw: unknown, idempotencyKey: string): Promise<{ autopayId: string; checkoutUrl: string }> => {
    assertOwner(ctx);
    if (!KEY_PATTERN.test(idempotencyKey)) throw AppError.validation("Try again.");
    const input = parseCheckout(raw);
    if (input.promoCode) {
      throw AppError.validation("Promo codes work with one-time payments. Remove the code to set up autopay.", {
        promoCode: ["Remove the code to set up autopay."],
      });
    }
    if (input.lines.some((l) => l.durationDays !== AUTOPAY_DAYS)) {
      throw AppError.validation(`Autopay is for ${AUTOPAY_DAYS} days at a time. Choose ${AUTOPAY_DAYS} days.`);
    }
    const provider = getBillingProvider();
    const now = new Date();

    const created = await forTenant(ctx, async (tx) => {
      const [existing] = await tx
        .select()
        .from(subscriptionAutopay)
        .where(and(eq(subscriptionAutopay.organizationId, ctx.orgId), eq(subscriptionAutopay.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existing) return { row: existing, fresh: false as const, startAt: null };

      const config = await readBillingConfig(tx);
      const quote = await buildQuote(tx, ctx.orgId, reachableBranchIds(ctx), input, now, config);
      if (!provider.supportsAutopay || !provider.createAutopay || !provider.checkoutAvailable()) {
        throw new AppError("unavailable", "Autopay is not available yet. You can pay once instead.");
      }
      const [live] = await tx
        .select({ id: subscriptionAutopay.id })
        .from(subscriptionAutopay)
        .where(and(eq(subscriptionAutopay.organizationId, ctx.orgId), inArray(subscriptionAutopay.status, ["authenticated", "active", "pending"])))
        .limit(1);
      if (live) throw AppError.rule("Autopay is already on for this restaurant. Stop it first if you want to change what it covers.");
      // A set-up that was never approved is dropped, so the owner can start again.
      await tx
        .update(subscriptionAutopay)
        .set({ status: "cancelled", updatedAt: now })
        .where(and(eq(subscriptionAutopay.organizationId, ctx.orgId), eq(subscriptionAutopay.status, "created")));

      const lines: PaymentLine[] = quote.rawLines.map((l) => ({
        branchId: l.branchId,
        productId: l.productId,
        productSlug: l.productSlug,
        productName: l.productName,
        branchName: l.branchName,
        days: AUTOPAY_DAYS,
        listPricePaise: l.listPricePaise,
        discountPaise: 0,
        amountPaise: l.listPricePaise,
        periodStart: null,
        periodEnd: null,
      }));
      const amountPaise = lines.reduce((sum, l) => sum + l.amountPaise, 0);
      if (amountPaise <= 0) throw AppError.rule("There is nothing to charge. Choose the outlets and products you want to pay for.");

      const [row] = await tx
        .insert(subscriptionAutopay)
        .values({
          organizationId: ctx.orgId,
          provider: provider.name,
          status: "created",
          idempotencyKey,
          periodDays: AUTOPAY_DAYS,
          amountPaise,
          lines,
          createdByUserId: ctx.userId,
        })
        .returning();
      if (!row) throw new Error("Autopay insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "billing.autopay_started",
        entity: { type: "subscription_autopay", id: row.id },
        after: { amountPaise, outlets: new Set(lines.map((l) => l.branchId)).size },
      });
      // The first charge waits for the soonest end of a trial or paid period among the chosen outlets, so nothing is paid twice for the same days.
      const ends = (await loadOrganizationAccess(tx, ctx.orgId, reachableBranchIds(ctx), now)).outlets
        .filter((o) => lines.some((l) => l.branchId === o.branchId))
        .map((o) => (o.core && (o.core.state === "trial" || o.core.state === "active") ? o.core.endsAt : null))
        .filter((d): d is Date => d !== null);
      const startAt = ends.length > 0 ? new Date(Math.min(...ends.map((d) => d.getTime()))) : null;
      return { row, fresh: true as const, startAt };
    });

    const row = created.row;
    const checkoutUrl = `/app/plan/pay/autopay/${row.id}`;
    if (!created.fresh) return { autopayId: row.id, checkoutUrl };
    try {
      const made = await provider.createAutopay!({
        autopayId: row.id,
        organizationId: ctx.orgId,
        amountPaise: row.amountPaise,
        periodDays: row.periodDays,
        startAt: created.startAt,
        description: "Kaleva subscription",
      });
      await forTenant(ctx, (tx) =>
        tx
          .update(subscriptionAutopay)
          .set({ providerPlanId: made.providerPlanId, providerSubscriptionId: made.providerSubscriptionId, updatedAt: new Date() })
          .where(eq(subscriptionAutopay.id, row.id)),
      );
      return { autopayId: row.id, checkoutUrl };
    } catch (error) {
      // Nothing was set up at the provider, so the attempt is closed and the owner can try again.
      await forTenant(ctx, (tx) =>
        tx.update(subscriptionAutopay).set({ status: "cancelled", updatedAt: new Date() }).where(eq(subscriptionAutopay.id, row.id)),
      ).catch(() => undefined);
      throw error;
    }
  },
);

/**
 * Stops autopay, at once. The provider is told first, and Kaleva shows autopay as off only after the provider has confirmed, so it
 * can never look stopped while still able to charge. If the provider cannot be reached, the owner is told and autopay stays on. The
 * owner keeps every day already paid for: access is decided by the paid-through dates, not by the schedule. Only the owner can do this.
 */
export const cancelAutopay = defineService(
  "subscriptions.cancelAutopay",
  async (ctx: TenantContext): Promise<{ stopped: true }> => {
    assertOwner(ctx);
    const provider = getBillingProvider();
    const found = await forTenant(ctx, async (tx) => {
      const [row] = await tx
        .select()
        .from(subscriptionAutopay)
        .where(and(eq(subscriptionAutopay.organizationId, ctx.orgId), inArray(subscriptionAutopay.status, [...LIVE_AUTOPAY, "halted"])))
        .orderBy(desc(subscriptionAutopay.createdAt))
        .limit(1);
      return row ?? null;
    });
    if (!found) throw AppError.notFound("Autopay is not switched on.");

    if (found.providerSubscriptionId) {
      try {
        if (!provider.cancelAutopay) throw new AppError("unavailable", "We could not stop autopay just now. Please contact us at info@nexgenfc.tech.");
        await provider.cancelAutopay(found.providerSubscriptionId);
      } catch (error) {
        // One the owner never approved can only be cleaned up later, if it is approved after all. Any other failure is shown, and autopay stays on.
        if (found.status !== "created") throw error;
      }
    }
    const now = new Date();
    await forTenant(ctx, async (tx) => {
      await tx
        .update(subscriptionAutopay)
        .set({ status: "cancelled", cancelRequestedAt: now, updatedAt: now })
        .where(eq(subscriptionAutopay.id, found.id));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "billing.autopay_stopped",
        entity: { type: "subscription_autopay", id: found.id },
        after: { previousStatus: found.status },
      });
    });
    return { stopped: true };
  },
);

export type AutopaySessionView =
  | { state: "ready"; autopayId: string; subscriptionId: string; amountPaise: number; keyId: string; description: string }
  | { state: "done" };

/**
 * What the pay page needs to open the provider's window for the owner to approve autopay: the subscription the server made, the
 * amount of one charge, and the public key id (never the secret). Only the owner of the restaurant it belongs to can read it.
 */
export const getAutopayCheckoutSession = defineService(
  "subscriptions.getAutopayCheckoutSession",
  async (ctx: TenantContext, autopayId: string): Promise<AutopaySessionView> => {
    assertOwner(ctx);
    if (!isUuid(autopayId)) throw AppError.notFound("We could not find that autopay.");
    const keyId = serverEnv().RAZORPAY_KEY_ID;
    return forTenant(ctx, async (tx) => {
      const [row] = await tx
        .select()
        .from(subscriptionAutopay)
        .where(and(eq(subscriptionAutopay.id, autopayId), eq(subscriptionAutopay.organizationId, ctx.orgId)))
        .limit(1);
      if (!row) throw AppError.notFound("We could not find that autopay.");
      if (row.status === "authenticated" || row.status === "active" || row.status === "pending") return { state: "done" as const };
      if (row.status !== "created" || row.provider !== "razorpay" || !row.providerSubscriptionId || !keyId) {
        throw AppError.notFound("We could not find that autopay.");
      }
      return {
        state: "ready" as const,
        autopayId: row.id,
        subscriptionId: row.providerSubscriptionId,
        amountPaise: row.amountPaise,
        keyId,
        description: "Kaleva subscription, charged every 30 days. Stop any time.",
      };
    });
  },
);

type AutopayStatusEvent = Extract<NormalisedBillingEvent, { type: "autopay.status" }>;
type AutopayChargeEvent = Extract<NormalisedBillingEvent, { type: "autopay.charged" }>;

/** Statuses an autopay can never leave, so a late message from the provider cannot bring it back. */
const FINAL_AUTOPAY = new Set(["cancelled", "completed"]);

/** Marks a payment row that was taken after autopay was stopped. It adds no time and is refunded. */
const STOPPED_CHARGE_NOTE = "autopay-charge-after-stop";

/**
 * Records where the provider says an autopay has got to. A failed charge also tells the owner, once. If the owner had already
 * dropped or stopped this autopay but the provider now says it is live (an approval that came in late), it is stopped at the
 * provider, so it can never charge.
 */
async function applyAutopayStatus(tx: Tx, event: AutopayStatusEvent): Promise<Applied> {
  const [auto] = await tx
    .select()
    .from(subscriptionAutopay)
    .where(and(eq(subscriptionAutopay.id, event.autopayId), eq(subscriptionAutopay.organizationId, event.organizationId)))
    .for("update");
  if (!auto) return { outcome: "ignored" };
  if (FINAL_AUTOPAY.has(auto.status)) {
    const live = event.status === "authenticated" || event.status === "active" || event.status === "pending";
    if (auto.status === "cancelled" && live && auto.providerSubscriptionId) {
      await audit(tx, {
        organizationId: auto.organizationId,
        actor: { type: "system" },
        action: "billing.autopay_zombie_stopped",
        entity: { type: "subscription_autopay", id: auto.id },
        after: { providerStatus: event.status },
      });
      return { outcome: "applied", followUp: { kind: "cancel_subscription", providerSubscriptionId: auto.providerSubscriptionId } };
    }
    return { outcome: "ignored" };
  }
  const now = new Date();
  await tx
    .update(subscriptionAutopay)
    .set({ status: event.status, nextChargeAt: event.nextChargeAt ?? auto.nextChargeAt, updatedAt: now })
    .where(eq(subscriptionAutopay.id, auto.id));
  await audit(tx, {
    organizationId: auto.organizationId,
    actor: { type: "system" },
    action: "billing.autopay_status",
    entity: { type: "subscription_autopay", id: auto.id },
    before: { status: auto.status },
    after: { status: event.status },
  });
  if (event.status === "halted") {
    await sendBillingNotice(tx, auto.organizationId, "payment_failed", `autopay-halted:${auto.id}`, null);
  }
  return { outcome: "applied" };
}

/**
 * One autopay charge succeeded. It becomes an ordinary payment (so the invoice, the paid-through dates and refunds all work as for
 * a one-time payment), and is applied once: the provider's payment id is unique, so a repeated message finds it and does nothing.
 * The amount must equal what the owner approved, or no time is added.
 *
 * A charge that arrives after the owner stopped autopay adds no time and is refunded in full, automatically. If the refund cannot
 * be made now, the event fails and the provider delivers it again, so the refund is tried again until it goes through.
 */
async function applyAutopayCharge(tx: Tx, event: AutopayChargeEvent): Promise<Applied> {
  const [auto] = await tx
    .select()
    .from(subscriptionAutopay)
    .where(and(eq(subscriptionAutopay.id, event.autopayId), eq(subscriptionAutopay.organizationId, event.organizationId)))
    .for("update");
  if (!auto) return { outcome: "ignored" };
  const stopped = FINAL_AUTOPAY.has(auto.status) || auto.cancelRequestedAt !== null;
  const refundOf = (paymentId: string): FollowUp => ({
    kind: "refund",
    organizationId: auto.organizationId,
    paymentId,
    providerPaymentId: event.providerPaymentId,
    amountPaise: event.amountPaise,
  });

  const [already] = await tx
    .select({ id: subscriptionPayments.id, status: subscriptionPayments.status, note: subscriptionPayments.note })
    .from(subscriptionPayments)
    .where(and(eq(subscriptionPayments.provider, auto.provider), eq(subscriptionPayments.providerPaymentId, event.providerPaymentId)))
    .limit(1);
  if (already) {
    // A charge taken after the stop whose refund did not go through yet: try the refund again.
    if (already.note === STOPPED_CHARGE_NOTE && already.status === "pending") return { outcome: "applied", followUp: refundOf(already.id) };
    return { outcome: "applied" };
  }

  if (stopped) {
    logger.warn("autopay charge arrived after autopay was stopped", { autopayId: auto.id });
    const [late] = await tx
      .insert(subscriptionPayments)
      .values({
        organizationId: auto.organizationId,
        provider: auto.provider,
        providerPaymentId: event.providerPaymentId,
        method: "upi",
        status: "pending",
        idempotencyKey: `autopay-${event.providerPaymentId}`,
        listTotalPaise: event.amountPaise,
        discountPaise: 0,
        totalPaise: event.amountPaise,
        failureReason: "Taken after autopay was stopped. Being refunded.",
        note: STOPPED_CHARGE_NOTE,
        lines: [],
      })
      .onConflictDoNothing()
      .returning({ id: subscriptionPayments.id });
    if (!late) return { outcome: "applied" };
    await audit(tx, {
      organizationId: auto.organizationId,
      actor: { type: "system" },
      action: "billing.autopay_charge_after_stop",
      entity: { type: "subscription_autopay", id: auto.id },
      after: { amountPaise: event.amountPaise, providerPaymentId: event.providerPaymentId },
    });
    return { outcome: "applied", followUp: refundOf(late.id) };
  }

  if (event.amountPaise !== auto.amountPaise) {
    logger.warn("autopay charge differs from what was approved", { autopayId: auto.id });
    await audit(tx, {
      organizationId: auto.organizationId,
      actor: { type: "system" },
      action: "billing.autopay_amount_mismatch",
      entity: { type: "subscription_autopay", id: auto.id },
      after: { approvedPaise: auto.amountPaise, chargedPaise: event.amountPaise },
    });
    return { outcome: "ignored" };
  }

  const [pay] = await tx
    .insert(subscriptionPayments)
    .values({
      organizationId: auto.organizationId,
      provider: auto.provider,
      providerPaymentId: event.providerPaymentId,
      method: "upi",
      status: "pending",
      idempotencyKey: `autopay-${event.providerPaymentId}`,
      listTotalPaise: auto.amountPaise,
      discountPaise: 0,
      totalPaise: auto.amountPaise,
      createdByUserId: auto.createdByUserId,
      lines: auto.lines.map((l) => ({ ...l, periodStart: null, periodEnd: null })),
    })
    .onConflictDoNothing()
    .returning();
  if (!pay) return { outcome: "applied" };

  const outcome = await applyPaymentSuccess(tx, pay.id, {
    organizationId: auto.organizationId,
    providerPaymentId: event.providerPaymentId,
    amountPaise: event.amountPaise,
    actor: { type: "system" },
  });
  await tx
    .update(subscriptionAutopay)
    .set({
      status: "active",
      chargeCount: auto.chargeCount + 1,
      nextChargeAt: event.nextChargeAt ?? auto.nextChargeAt,
      updatedAt: new Date(),
    })
    .where(eq(subscriptionAutopay.id, auto.id));
  return { outcome: outcome === "applied" || outcome === "duplicate" ? "applied" : "ignored" };
}

/* ---------- The pay page ---------- */

export type CheckoutSessionView =
  | { state: "ready"; paymentId: string; orderId: string; amountPaise: number; keyId: string; description: string }
  | { state: "paid" };

/**
 * What the pay page needs to open Razorpay's checkout for one payment: the order the server made, the amount the server worked
 * out, and the public key id (never the secret). Only the owner of the restaurant the payment belongs to can read it. A payment
 * that is already paid says so, and one that is not Razorpay's, or has no order, is not found.
 */
export const getCheckoutSession = defineService(
  "subscriptions.getCheckoutSession",
  async (ctx: TenantContext, paymentId: string): Promise<CheckoutSessionView> => {
    assertOwner(ctx);
    if (!isUuid(paymentId)) throw AppError.notFound("We could not find that payment.");
    const keyId = serverEnv().RAZORPAY_KEY_ID;
    return forTenant(ctx, async (tx) => {
      const [pay] = await tx
        .select()
        .from(subscriptionPayments)
        .where(and(eq(subscriptionPayments.id, paymentId), eq(subscriptionPayments.organizationId, ctx.orgId)))
        .limit(1);
      if (!pay) throw AppError.notFound("We could not find that payment.");
      if (pay.appliedAt || pay.status === "succeeded") return { state: "paid" as const };
      if (pay.provider !== "razorpay" || !pay.providerOrderId || !keyId || (pay.status !== "pending" && pay.status !== "failed")) {
        throw AppError.notFound("We could not find that payment.");
      }
      return {
        state: "ready" as const,
        paymentId: pay.id,
        orderId: pay.providerOrderId,
        amountPaise: pay.totalPaise,
        keyId,
        description: "Kaleva subscription",
      };
    });
  },
);

/* ---------- Webhooks ---------- */

/**
 * Things to do after an event has been recorded, outside the database transaction because they call the provider. They run
 * before the event is marked processed, so a failure makes the provider deliver the event again and they are tried again.
 */
type FollowUp =
  | { kind: "cancel_subscription"; providerSubscriptionId: string }
  | { kind: "refund"; organizationId: string; paymentId: string; providerPaymentId: string; amountPaise: number };
type Applied = { outcome: "applied" | "ignored"; followUp?: FollowUp };

async function applyEvent(event: NormalisedBillingEvent): Promise<Applied> {
  return withScope(systemScope(event.organizationId), async (tx): Promise<Applied> => {
    switch (event.type) {
      case "payment.succeeded": {
        const outcome = await applyPaymentSuccess(tx, event.paymentId, {
          organizationId: event.organizationId,
          providerPaymentId: event.providerPaymentId,
          amountPaise: event.amountPaise,
          actor: { type: "system" },
        });
        return { outcome: outcome === "applied" || outcome === "duplicate" ? "applied" : "ignored" };
      }
      case "payment.failed": {
        const failed = await markPaymentFailed(tx, event.organizationId, event.paymentId, event.reason);
        return { outcome: failed ? "applied" : "ignored" };
      }
      case "payment.refunded": {
        const [pay] = await tx
          .select()
          .from(subscriptionPayments)
          .where(and(eq(subscriptionPayments.id, event.paymentId), eq(subscriptionPayments.organizationId, event.organizationId)))
          .for("update");
        if (!pay) return { outcome: "ignored" };
        await recordRefundRow(tx, pay, { amountPaise: event.amountPaise, reason: "Refunded by the payment provider", providerRefundId: event.providerRefundId, actor: { type: "system" }, revokeAccess: false });
        return { outcome: "applied" };
      }
      case "autopay.status":
        return applyAutopayStatus(tx, event);
      case "autopay.charged":
        return applyAutopayCharge(tx, event);
    }
  });
}

/** Runs what an event asked for after its record is safe. A failure here is thrown, so the provider delivers the event again. */
async function runFollowUp(provider: BillingProvider, followUp: FollowUp): Promise<void> {
  if (followUp.kind === "cancel_subscription") {
    if (!provider.cancelAutopay) throw new Error("This provider cannot stop autopay");
    await provider.cancelAutopay(followUp.providerSubscriptionId);
    return;
  }
  if (!provider.refundPayment) throw new Error("This provider cannot refund");
  const refund = await provider.refundPayment(followUp.providerPaymentId, followUp.amountPaise, `autopay-stop-${followUp.paymentId}`);
  await withScope(systemScope(followUp.organizationId), async (tx) => {
    const [pay] = await tx
      .select()
      .from(subscriptionPayments)
      .where(and(eq(subscriptionPayments.id, followUp.paymentId), eq(subscriptionPayments.organizationId, followUp.organizationId)))
      .for("update");
    if (!pay || pay.refundedPaise >= pay.totalPaise) return;
    await recordRefundRow(tx, pay, {
      amountPaise: followUp.amountPaise,
      reason: "Autopay had been stopped, so this charge was refunded automatically",
      providerRefundId: refund.providerRefundId,
      actor: { type: "system" },
      revokeAccess: false,
    });
    await tx
      .update(subscriptionPayments)
      .set({ failureReason: "Taken after autopay was stopped. Refunded in full.", updatedAt: new Date() })
      .where(eq(subscriptionPayments.id, pay.id));
  });
}

/** A set-up older than this was abandoned, so it is not looked up again. */
const SYNC_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Catches up an autopay that was set up but never marked approved. The provider's signed message is how an approval normally
 * arrives, but a message can be lost (the event not switched on at the provider, a failed delivery). So when the owner opens their
 * plan, a set-up still waiting for approval is checked with the provider directly, using Kaleva's own secret key, and the answer goes
 * through the very same code as the webhook. Nothing the browser says is believed, and only the owner's own restaurant is looked at.
 * If the provider cannot be reached it changes nothing and the owner's page still loads.
 */
export const syncAutopay = defineService(
  "subscriptions.syncAutopay",
  async (ctx: TenantContext): Promise<{ changed: boolean }> => {
    assertOwner(ctx);
    const provider = getBillingProvider();
    if (!provider.fetchAutopayStatus) return { changed: false };
    const waiting = await forTenant(ctx, async (tx) => {
      const [row] = await tx
        .select({ id: subscriptionAutopay.id, providerSubscriptionId: subscriptionAutopay.providerSubscriptionId, createdAt: subscriptionAutopay.createdAt })
        .from(subscriptionAutopay)
        .where(
          and(
            eq(subscriptionAutopay.organizationId, ctx.orgId),
            eq(subscriptionAutopay.provider, provider.name),
            eq(subscriptionAutopay.status, "created"),
          ),
        )
        .orderBy(desc(subscriptionAutopay.createdAt))
        .limit(1);
      return row ?? null;
    });
    if (!waiting?.providerSubscriptionId || Date.now() - waiting.createdAt.getTime() > SYNC_WINDOW_MS) return { changed: false };

    let reported: Awaited<ReturnType<NonNullable<BillingProvider["fetchAutopayStatus"]>>>;
    try {
      reported = await provider.fetchAutopayStatus(waiting.providerSubscriptionId);
    } catch {
      return { changed: false };
    }
    if (!reported) return { changed: false };

    const applied = await applyEvent({
      id: `sync:${waiting.id}:${reported.status}`,
      type: "autopay.status",
      organizationId: ctx.orgId,
      autopayId: waiting.id,
      status: reported.status,
      nextChargeAt: reported.nextChargeAt,
    });
    if (applied.followUp) await runFollowUp(provider, applied.followUp);
    return { changed: applied.outcome === "applied" };
  },
);

/**
 * Finds the restaurant and payment an event is about, from the provider's own order or payment id. The lookup is by what the
 * provider sent, inside the provider's own rows, so an event can only ever touch a payment that this provider order was made for.
 */
async function resolveEvent(providerName: string, event: ParsedBillingEvent): Promise<NormalisedBillingEvent | null> {
  if (!("ref" in event)) return event;
  if (event.type === "autopay.status" || event.type === "autopay.charged") {
    const subscriptionId = event.ref.providerSubscriptionId;
    if (!subscriptionId) return null;
    const [auto] = await forSystem((tx) =>
      tx
        .select({ id: subscriptionAutopay.id, organizationId: subscriptionAutopay.organizationId })
        .from(subscriptionAutopay)
        .where(and(eq(subscriptionAutopay.provider, providerName), eq(subscriptionAutopay.providerSubscriptionId, subscriptionId)))
        .limit(1),
    );
    if (!auto) return null;
    const scope = { id: event.id, organizationId: auto.organizationId, autopayId: auto.id };
    return event.type === "autopay.status"
      ? { ...scope, type: "autopay.status", status: event.status, nextChargeAt: event.nextChargeAt }
      : { ...scope, type: "autopay.charged", providerPaymentId: event.providerPaymentId, amountPaise: event.amountPaise, nextChargeAt: event.nextChargeAt };
  }
  const { orderId, providerPaymentId } = event.ref;
  const match = orderId
    ? eq(subscriptionPayments.providerOrderId, orderId)
    : providerPaymentId
      ? eq(subscriptionPayments.providerPaymentId, providerPaymentId)
      : null;
  if (!match) return null;
  const [row] = await forSystem((tx) =>
    tx
      .select({ id: subscriptionPayments.id, organizationId: subscriptionPayments.organizationId })
      .from(subscriptionPayments)
      .where(and(eq(subscriptionPayments.provider, providerName), match))
      .limit(1),
  );
  if (!row) return null;
  const base = { id: event.id, organizationId: row.organizationId, paymentId: row.id };
  switch (event.type) {
    case "payment.succeeded":
      return { ...base, type: "payment.succeeded", providerPaymentId: event.providerPaymentId, amountPaise: event.amountPaise };
    case "payment.failed":
      return { ...base, type: "payment.failed", reason: event.reason };
    case "payment.refunded":
      return { ...base, type: "payment.refunded", providerRefundId: event.providerRefundId, amountPaise: event.amountPaise };
    default:
      return null;
  }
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
  async (rawBody: string, signature: string | null, meta: WebhookMeta = { eventId: null }): Promise<WebhookResult> => {
    const secret = serverEnv().BILLING_WEBHOOK_SECRET;
    if (!secret) throw new AppError("unavailable", "Billing webhooks are not configured.");
    const provider = getBillingProvider();
    if (!signature || !provider.verifyWebhookSignature(rawBody, signature, secret)) {
      throw AppError.unauthenticated("The signature is not valid.");
    }
    const parsed = provider.parseWebhook(rawBody, meta);
    if (!parsed) return { outcome: "unparsed" };
    const event = parsed;

    const recorded = await forSystem((tx) =>
      recordWebhookEvent(tx, { provider: provider.name, eventId: event.id, eventType: event.type, payload: rawBody }),
    );
    if (recorded.status === "processed") return { outcome: "duplicate", eventId: event.id };

    try {
      // An event that names the provider's own order or payment is matched to Kaleva's payment here. One that matches nothing of
      // ours (another product on the same Razorpay account, say) is ignored.
      const resolved = await resolveEvent(provider.name, event);
      const applied: Applied = resolved ? await applyEvent(resolved) : { outcome: "ignored" };
      if (applied.followUp) await runFollowUp(provider, applied.followUp);
      await forSystem((tx) => markWebhookProcessed(tx, recorded.id));
      return { outcome: applied.outcome, eventId: event.id };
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
  // The provider tells us about a refund we may have made ourselves. Recognise it before the amount check, so it is not counted twice.
  if (input.providerRefundId) {
    const [known] = await tx
      .select({ id: subscriptionRefunds.id })
      .from(subscriptionRefunds)
      .where(and(eq(subscriptionRefunds.paymentId, pay.id), eq(subscriptionRefunds.providerRefundId, input.providerRefundId)))
      .limit(1);
    if (known) return "duplicate";
  }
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
    const lines = pay.lines;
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
  /** Whether the provider can charge on a schedule, so the pay form may offer autopay. */
  autopayAvailable: boolean;
  /** The autopay the restaurant has now, if any. */
  autopay: AutopayView | null;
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
      const payRows = await tx
        .select()
        .from(subscriptionPayments)
        .where(eq(subscriptionPayments.organizationId, ctx.orgId))
        .orderBy(desc(subscriptionPayments.createdAt))
        .limit(12);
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
          lines: readLines(p.lines).map((l) => ({ branchName: l.branchName, productName: l.productName, days: l.days, periodEnd: l.periodEnd })),
        })),
        providerReady: provider.checkoutAvailable(),
        autopayAvailable: provider.supportsAutopay && provider.checkoutAvailable(),
        autopay: await readAutopayView(tx, ctx.orgId),
      };
    });
  },
);

/* ---------- Sandbox (development and preview only) ---------- */

/**
 * Plays the part of the payment provider by sending the same signed webhook a real one would. Refused unless the sandbox is on
 * (`devUiEnabled`) and only for the caller's own payment, so it can never move money for real.
 */
export const simulateProviderOutcome = defineService(
  "subscriptions.simulateProviderOutcome",
  async (
    ctx: TenantContext,
    input: { kind: "payment"; id: string; outcome: "success" | "failure" },
  ): Promise<WebhookResult> => {
    const { devUiEnabled } = await import("@/lib/flags");
    if (!devUiEnabled(process.env)) throw AppError.notFound("Not found.");
    assertOwner(ctx);
    const secret = serverEnv().BILLING_WEBHOOK_SECRET;
    if (!secret) throw new AppError("unavailable", "Billing webhooks are not configured.");
    const { randomBytes } = await import("node:crypto");
    const { signWebhookBody } = await import("./billing-provider");
    const [pay] = await forTenant(ctx, (tx) =>
      tx.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, input.id)).limit(1),
    );
    if (!pay) throw AppError.notFound("We could not find that payment.");
    const body: Record<string, unknown> =
      input.outcome === "success"
        ? { type: "payment.succeeded", paymentId: pay.id, providerPaymentId: `pay_${randomBytes(8).toString("hex")}`, amountPaise: pay.totalPaise }
        : { type: "payment.failed", paymentId: pay.id, reason: "Declined in the sandbox" };
    const raw = JSON.stringify({ id: `evt_${randomBytes(8).toString("hex")}`, organizationId: ctx.orgId, ...body });
    return handleBillingWebhook(raw, signWebhookBody(raw, secret));
  },
);

/* ---------- Background jobs (system scope) ---------- */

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

