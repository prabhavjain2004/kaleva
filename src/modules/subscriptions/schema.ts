import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { kalevaPlatform, systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

/**
 * One price a product is sold at: the price per outlet for a number of days, no GST added. The list lives on the product
 * (`plans.prices`) because it is a small, bounded list that is always read and edited together with its product. At most
 * `PLAN_PRICES_MAX` entries, each length at most once. The server is the only source of price: the client never sends one.
 */
export type PlanPrice = { durationDays: number; pricePaise: number; active: boolean };
export const PLAN_PRICES_MAX = 50;

/**
 * The product catalogue (Tech_8.2.1, HLD_8.2.1). A row is one thing Kaleva sells per outlet: the core POS
 * subscription, or an optional add-on such as Inventory. Names, descriptions and what can be bought are edited by a
 * Super Admin; nothing about them is hardcoded in the app. The table is still called `plans` so existing keys and
 * links hold.
 *
 * `max_outlets`, `max_staff`, `max_monthly_orders` and `features` belong to the old tiered plans. They are no longer
 * read: Kaleva does not limit staff, orders, tables or menu items. They are dropped in a later, reviewed migration.
 */
export const plans = pgTable(
  "plans",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    active: boolean("active").notNull().default(true),
    /** `core` is the subscription every outlet needs. `addon` is optional and needs the core one. */
    kind: text("kind").notNull().default("core"),
    /** False keeps the product out of checkout (for example CRM before it launches). */
    sellable: boolean("sellable").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    maxOutlets: integer("max_outlets").notNull().default(1),
    maxStaff: integer("max_staff").notNull().default(5),
    maxMonthlyOrders: integer("max_monthly_orders").notNull().default(500),
    /** List of enabled module keys, e.g. ["ordering", "kitchen", "billing", "reports", "inventory"] */
    features: text("features").array().notNull().default(sql`'{}'::text[]`),
    /** What the product is sold for: one entry per length. Replaces the old `plan_prices` table. Validated on every save. */
    prices: jsonb("prices").$type<PlanPrice[]>().notNull().default(sql`'[]'::jsonb`),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("plans_slug_uq").on(t.slug),
    check(
      "plans_prices_chk",
      sql`jsonb_typeof(${t.prices}) = 'array' and jsonb_array_length(${t.prices}) <= ${sql.raw(String(PLAN_PRICES_MAX))}`,
    ),
    check("plans_kind_chk", sql`${t.kind} in ('core', 'addon')`),
    check("plans_max_outlets_chk", sql`${t.maxOutlets} >= 1`),
    check("plans_max_staff_chk", sql`${t.maxStaff} >= 1`),
    check("plans_max_orders_chk", sql`${t.maxMonthlyOrders} >= 1`),
  ],
);

/** @deprecated Replaced by `plans.prices`. Kept only until the drop migration after the data is checked. Nothing reads it. */
export const planPrices = pgTable(
  "plan_prices",
  {
    id: id(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    /** Legacy (monthly or annual). Replaced by `duration_days`; dropped in a later migration. */
    billingCycle: text("billing_cycle"),
    /** How many days one purchase at this price covers, for example 30, 90, 180 or 360. */
    durationDays: integer("duration_days").notNull().default(30),
    /** The price for one outlet for `duration_days`. No GST is added. */
    pricePaise: paise("price_paise").notNull(),
    currency: text("currency").notNull().default("INR"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    check("plan_prices_duration_chk", sql`${t.durationDays} between 1 and 3660`),
    check("plan_prices_amount_chk", sql`${t.pricePaise} >= 0`),
    uniqueIndex("plan_prices_plan_duration_uq").on(t.planId, t.durationDays),
  ],
);

/**
 * Subscriptions (Tech_8.2.1, HLD_8.2.3).
 * Tracks the commercial subscription lifecycle of an organization.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("trial"),
    billingCycle: text("billing_cycle").notNull().default("monthly"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true })
      .notNull()
      .defaultNow(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }).notNull(),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    providerSubscriptionId: text("provider_subscription_id"),
    /** When `status` last changed. Dunning measures how long a restaurant has been in a state from here. */
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** The status the restaurant was last emailed about, so each step is announced once. */
    noticeSentFor: text("notice_sent_for"),
    /** Who suspended the restaurant: `billing` (unpaid) lifts when payment arrives; `platform` does not. */
    suspendedBy: text("suspended_by"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("subscriptions_org_uq").on(t.organizationId),
    check("subscriptions_suspended_by_chk", sql`${t.suspendedBy} is null or ${t.suspendedBy} in ('billing', 'platform')`),
    check(
      "subscriptions_status_chk",
      sql`${t.status} in ('trial', 'active', 'past_due', 'grace', 'suspended', 'cancelled', 'expired')`,
    ),
    check("subscriptions_cycle_chk", sql`${t.billingCycle} in ('monthly', 'annual')`),
    ...tenantPolicies("subscriptions"),
    // Dunning and notices sweep every restaurant under forSystem.
    ...systemPolicies("subscriptions"),
    pgPolicy("subscriptions_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/**
 * Overrides (Tech_8.2.1, Tech_8.1.2): a per-restaurant exception that the platform sets. `kind` says which sort.
 * - `entitlement`: an exception to a product or module (`feature_key` is a product slug or module key).
 * - `flag`: a feature-flag switch for this restaurant (`feature_key` is the flag key; `limit_value` stays empty).
 * Both sorts are tenant-readable, platform-written and need the same row-level rules, so they share one table.
 */
export const OVERRIDE_KINDS = ["entitlement", "flag"] as const;
export type OverrideKind = (typeof OVERRIDE_KINDS)[number];

export const entitlementOverrides = pgTable(
  "entitlement_overrides",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    kind: text("kind").$type<OverrideKind>().notNull().default("entitlement"),
    featureKey: text("feature_key").notNull(),
    limitValue: integer("limit_value"),
    enabled: boolean("enabled").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("entitlement_overrides_org_kind_key_uq").on(t.organizationId, t.kind, t.featureKey),
    check("entitlement_overrides_kind_chk", sql`${t.kind} in ('entitlement', 'flag')`),
    check("entitlement_overrides_flag_chk", sql`${t.kind} <> 'flag' or ${t.limitValue} is null`),
    ...tenantPolicies("entitlement_overrides"),
    pgPolicy("entitlement_overrides_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/**
 * @deprecated Replaced by the flag list in code (`flags.ts`) plus optional `platform_settings` rows named `flag.<key>`.
 * Kept only until the drop migration after the data is checked. Nothing reads it.
 */
export const featureFlags = pgTable(
  "feature_flags",
  {
    id: id(),
    key: text("key").notNull(),
    description: text("description"),
    defaultBool: boolean("default_bool").notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex("feature_flags_key_uq").on(t.key)],
);

/**
 * @deprecated Replaced by `entitlement_overrides` rows with kind `flag`. Kept only until the drop migration after the data is
 * checked. Nothing reads it.
 */
export const featureFlagOverrides = pgTable(
  "feature_flag_overrides",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    flagKey: text("flag_key").notNull(),
    enabled: boolean("enabled").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("feature_flag_overrides_org_key_uq").on(t.organizationId, t.flagKey),
    ...tenantPolicies("feature_flag_overrides"),
    pgPolicy("feature_flag_overrides_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/**
 * Usage Tracking (Tech_8.5.1).
 * Aggregates monthly orders, outlets, and staff counts per organization.
 */
export const usageRecords = pgTable(
  "usage_records",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    metric: text("metric").notNull(),
    period: text("period").notNull(),
    count: integer("count").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("usage_records_org_metric_period_uq").on(t.organizationId, t.metric, t.period),
    check("usage_records_metric_chk", sql`${t.metric} in ('outlets', 'staff', 'monthly_orders')`),
    ...tenantPolicies("usage_records"),
    // The outbox consumer counts orders under forSystem.
    ...systemPolicies("usage_records"),
    pgPolicy("usage_records_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/**
 * Platform Invoices for Restaurant Subscription Fees (Tech_8.3.4).
 */
export const subscriptionInvoices = pgTable(
  "subscription_invoices",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, {
      onDelete: "set null",
    }),
    invoiceNumber: text("invoice_number").notNull(),
    /** Total charged. Kaleva adds no GST, so this is also the subtotal. */
    amountPaise: paise("amount_paise").notNull(),
    subtotalPaise: paise("subtotal_paise").notNull().default(0),
    taxPaise: paise("tax_paise").notNull().default(0),
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    /** What the invoice is for, for example "Growth plan, monthly". */
    description: text("description").notNull().default("Kaleva subscription"),
    currency: text("currency").notNull().default("INR"),
    status: text("status").notNull().default("paid"),
    /** The provider's id for the charge, so a repeated webhook cannot issue a second invoice. */
    providerPaymentId: text("provider_payment_id"),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("subscription_invoices_num_uq").on(t.invoiceNumber),
    uniqueIndex("subscription_invoices_provider_payment_uq")
      .on(t.organizationId, t.providerPaymentId)
      .where(sql`${t.providerPaymentId} is not null`),
    check(
      "subscription_invoices_status_chk",
      sql`${t.status} in ('draft', 'open', 'paid', 'uncollectible', 'void')`,
    ),
    ...tenantPolicies("subscription_invoices"),
    ...systemPolicies("subscription_invoices"),
    pgPolicy("subscription_invoices_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/**
 * Webhook Events (Tech_8.3.2).
 * Verifiable, idempotent event processing log for payment and billing providers.
 */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: text("payload").notNull(),
    status: text("status").notNull().default("pending"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    error: text("error"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("webhook_events_provider_event_uq").on(t.provider, t.eventId),
    check("webhook_events_status_chk", sql`${t.status} in ('pending', 'processed', 'failed')`),
    // Provider payloads belong to no single tenant, so only system work may read or write them.
    ...systemPolicies("webhook_events"),
  ],
);

/**
 * Tenant Deletion Requests with Grace Period (Tech_8.6.3, UX_8.6.1).
 */
export const tenantDeletions = pgTable(
  "tenant_deletions",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").notNull(),
    reason: text("reason").notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("pending"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("tenant_deletions_org_idx").on(t.organizationId),
    check("tenant_deletions_status_chk", sql`${t.status} in ('pending', 'cancelled', 'executed')`),
    ...tenantPolicies("tenant_deletions"),
    // The deletion job finds requests that are due across every restaurant.
    ...systemPolicies("tenant_deletions"),
    pgPolicy("tenant_deletions_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/** The platform role may do everything on a table the Super Admin console manages for restaurants. */
function platformAll(table: string) {
  return pgPolicy(`${table}_platform`, {
    for: "all",
    to: kalevaPlatform,
    using: sql`true`,
    withCheck: sql`true`,
  });
}

export const ENTITLEMENT_SOURCES = ["trial", "paid", "granted"] as const;

/**
 * What one outlet may use (HLD_8.2.3). One row per outlet and product. The row stores only dates: whether the outlet is in a
 * trial, paid up, in its short payment window or expired is worked out from those dates and the billing settings at the
 * moment of each request (`resolveAccess`). So access stays right even when no background job has run.
 */
export const branchEntitlements = pgTable(
  "branch_entitlements",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    /** How the current access was obtained, for display and history. */
    source: text("source").notNull().default("trial"),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    /** Exact instant the paid period ends. Never a calendar month: 30 days is 30 times 24 hours. */
    paidThrough: timestamp("paid_through", { withTimezone: true }),
    /** The owner switched an add-on off. It runs to its paid-through time and is not renewed. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("branch_entitlements_branch_product_uq").on(t.branchId, t.productId),
    index("branch_entitlements_org_idx").on(t.organizationId),
    check("branch_entitlements_source_chk", sql`${t.source} in ('trial', 'paid', 'granted')`),
    ...tenantPolicies("branch_entitlements"),
    // Reminders and the daily sweep read every restaurant's entitlements under forSystem.
    ...systemPolicies("branch_entitlements"),
    platformAll("branch_entitlements"),
  ],
);

export const ENTITLEMENT_EVENT_TYPES = [
  "trial_started",
  "trial_extended",
  "activated",
  "renewed",
  "granted",
  "deactivated",
  "reactivated",
  "expired",
  "refunded",
] as const;

export const SUBSCRIPTION_PAYMENT_METHODS = ["upi", "manual"] as const;
export const SUBSCRIPTION_PAYMENT_STATUSES = [
  "created",
  "pending",
  "succeeded",
  "failed",
  "refunded",
  "partially_refunded",
] as const;

export const PROMO_DISCOUNT_TYPES = ["percent", "amount"] as const;

/**
 * Promo codes, managed by a Super Admin (PRD section 9). A code is a temporary offer, never a permanent price: it is applied to
 * one payment, and what it took off is stored on that payment and its lines.
 */
export const promoCodes = pgTable(
  "promo_codes",
  {
    id: id(),
    /** Stored in capitals. Matching ignores case. */
    code: text("code").notNull(),
    description: text("description"),
    discountType: text("discount_type").notNull(),
    percentBp: integer("percent_bp"),
    amountPaise: paise("amount_paise"),
    /** Product slugs the code applies to. Empty means every product. */
    productSlugs: text("product_slugs").array().notNull().default(sql`'{}'::text[]`),
    firstPaymentOnly: boolean("first_payment_only").notNull().default(false),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    maxRedemptions: integer("max_redemptions"),
    perOrgLimit: integer("per_org_limit").notNull().default(1),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("promo_codes_code_uq").on(t.code),
    check("promo_codes_type_chk", sql`${t.discountType} in ('percent', 'amount')`),
    check(
      "promo_codes_value_chk",
      sql`(${t.discountType} = 'percent' and ${t.percentBp} between 1 and 10000 and ${t.amountPaise} is null) or (${t.discountType} = 'amount' and ${t.amountPaise} > 0 and ${t.percentBp} is null)`,
    ),
    check("promo_codes_limits_chk", sql`(${t.maxRedemptions} is null or ${t.maxRedemptions} >= 1) and ${t.perOrgLimit} >= 1`),
  ],
);

/**
 * A payment for subscription time (Tech_8.3.2). Created before the owner pays, with the price it was quoted at. It turns
 * into access only when a verified provider webhook (or a Super Admin recording an offline payment) marks it `succeeded`,
 * and `applied_at` makes sure that happens once however many times the webhook arrives.
 */
/** What a payment buys: one outlet, one product, a number of days (Tech_8.3.2). Dates are ISO strings. */
export type PaymentLine = {
  branchId: string;
  productId: string;
  productSlug: string;
  productName: string;
  branchName: string;
  /** Days of access this line adds. */
  days: number;
  listPricePaise: number;
  discountPaise: number;
  amountPaise: number;
  /** The paid period this line produced, filled when the payment is applied. */
  periodStart: string | null;
  periodEnd: string | null;
};

export const subscriptionPayments = pgTable(
  "subscription_payments",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerOrderId: text("provider_order_id"),
    providerPaymentId: text("provider_payment_id"),
    method: text("method").notNull().default("upi"),
    status: text("status").notNull().default("created"),
    /** Stops the same checkout being created twice when a button is pressed twice. */
    idempotencyKey: text("idempotency_key").notNull(),
    listTotalPaise: paise("list_total_paise").notNull(),
    discountPaise: paise("discount_paise").notNull().default(0),
    /** What the owner pays. No GST is added. */
    totalPaise: paise("total_paise").notNull(),
    promoCodeId: uuid("promo_code_id").references(() => promoCodes.id, { onDelete: "set null" }),
    promoCode: text("promo_code"),
    refundedPaise: paise("refunded_paise").notNull().default(0),
    failureReason: text("failure_reason"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** Set in the same transaction that extends the entitlements. A second webhook sees it and does nothing. */
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    invoiceId: uuid("invoice_id"),
    createdByUserId: uuid("created_by_user_id"),
    /** For a payment recorded by a Super Admin: the written reason. */
    note: text("note"),
    /** What the payment buys, one entry per outlet and product. */
    lines: jsonb("lines").$type<PaymentLine[]>().notNull().default(sql`'[]'::jsonb`),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("subscription_payments_idem_uq").on(t.organizationId, t.idempotencyKey),
    uniqueIndex("subscription_payments_provider_payment_uq")
      .on(t.provider, t.providerPaymentId)
      .where(sql`${t.providerPaymentId} is not null`),
    index("subscription_payments_org_idx").on(t.organizationId, t.createdAt),
    index("subscription_payments_order_idx").on(t.provider, t.providerOrderId),
    // A promo code is redeemed by a payment that used it and was applied. This index serves the redemption counts.
    index("subscription_payments_promo_idx")
      .on(t.promoCodeId, t.organizationId)
      .where(sql`${t.promoCodeId} is not null and ${t.appliedAt} is not null`),
    check("subscription_payments_method_chk", sql`${t.method} in ('upi', 'manual')`),
    check(
      "subscription_payments_status_chk",
      sql`${t.status} in ('created', 'pending', 'succeeded', 'failed', 'refunded', 'partially_refunded')`,
    ),
    check(
      "subscription_payments_amounts_chk",
      sql`${t.totalPaise} >= 0 and ${t.discountPaise} >= 0 and ${t.refundedPaise} >= 0`,
    ),
    ...tenantPolicies("subscription_payments"),
    ...systemPolicies("subscription_payments"),
    platformAll("subscription_payments"),
  ],
);

/**
 * Autopay: the owner approved the payment provider to charge their account every cycle (PRD section 12). One row is one
 * subscription at the provider. Each charge it makes becomes an ordinary row in `subscription_payments`, so invoices, paid-through
 * dates and refunds work exactly as for a one-time payment. This row only remembers what was approved: which outlets and products,
 * the amount for each cycle, and where the provider has got to. A restaurant has at most one live autopay.
 */
export const subscriptionAutopay = pgTable(
  "subscription_autopay",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerPlanId: text("provider_plan_id"),
    providerSubscriptionId: text("provider_subscription_id"),
    /** created (not approved yet), authenticated (approved, first charge to come), active, pending (a charge failed, retrying),
     *  halted (the provider gave up), cancelled, completed. */
    status: text("status").notNull().default("created"),
    /** Stops the same set-up being made twice when a button is pressed twice. */
    idempotencyKey: text("idempotency_key").notNull(),
    /** Days of access one charge adds. */
    periodDays: integer("period_days").notNull().default(30),
    /** What one charge costs. */
    amountPaise: paise("amount_paise").notNull(),
    /** What each charge buys, one entry per outlet and product. Dates are left empty: they are worked out at each charge. */
    lines: jsonb("lines").$type<PaymentLine[]>().notNull().default(sql`'[]'::jsonb`),
    chargeCount: integer("charge_count").notNull().default(0),
    /** When the provider will charge next, as it last told us. */
    nextChargeAt: timestamp("next_charge_at", { withTimezone: true }),
    /** The owner asked to stop. The provider stops at the end of the cycle already paid for. */
    cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("subscription_autopay_idem_uq").on(t.organizationId, t.idempotencyKey),
    uniqueIndex("subscription_autopay_provider_sub_uq")
      .on(t.provider, t.providerSubscriptionId)
      .where(sql`${t.providerSubscriptionId} is not null`),
    // One live autopay per restaurant. A set-up that was never approved does not count once it is cancelled.
    uniqueIndex("subscription_autopay_live_uq")
      .on(t.organizationId)
      .where(sql`${t.status} in ('created', 'authenticated', 'active', 'pending')`),
    index("subscription_autopay_org_idx").on(t.organizationId, t.createdAt),
    check(
      "subscription_autopay_status_chk",
      sql`${t.status} in ('created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed')`,
    ),
    check("subscription_autopay_amount_chk", sql`${t.amountPaise} > 0 and ${t.periodDays} > 0 and ${t.chargeCount} >= 0`),
    ...tenantPolicies("subscription_autopay"),
    ...systemPolicies("subscription_autopay"),
    platformAll("subscription_autopay"),
  ],
);

/** Append-only record of money handed back (Tech_8.3.2). */
export const subscriptionRefunds = pgTable(
  "subscription_refunds",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => subscriptionPayments.id, { onDelete: "restrict" }),
    amountPaise: paise("amount_paise").notNull(),
    reason: text("reason").notNull(),
    providerRefundId: text("provider_refund_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("subscription_refunds_payment_idx").on(t.paymentId),
    uniqueIndex("subscription_refunds_provider_uq")
      .on(t.paymentId, t.providerRefundId)
      .where(sql`${t.providerRefundId} is not null`),
    check("subscription_refunds_amount_chk", sql`${t.amountPaise} > 0`),
    ...tenantPolicies("subscription_refunds"),
    ...systemPolicies("subscription_refunds"),
    platformAll("subscription_refunds"),
  ],
);

/**
 * @deprecated A redemption is now a `subscription_payments` row with `promo_code_id` set and `applied_at` set (it is counted once,
 * because `applied_at` is set once). Kept only until the drop migration after the data is checked. Nothing reads it.
 */
export const promoRedemptions = pgTable(
  "promo_redemptions",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    promoCodeId: uuid("promo_code_id")
      .notNull()
      .references(() => promoCodes.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => subscriptionPayments.id, { onDelete: "cascade" }),
    discountPaise: paise("discount_paise").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("promo_redemptions_payment_uq").on(t.promoCodeId, t.paymentId),
    index("promo_redemptions_org_idx").on(t.organizationId, t.promoCodeId),
    ...tenantPolicies("promo_redemptions"),
    ...systemPolicies("promo_redemptions"),
    platformAll("promo_redemptions"),
  ],
);

