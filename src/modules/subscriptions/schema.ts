import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { kalevaPlatform, systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Plans and pricing (Tech_8.2.1, HLD_8.2.1).
 * Configurable plans with limits and features stored in the database.
 * Pricing is never hardcoded.
 */
export const plans = pgTable(
  "plans",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    active: boolean("active").notNull().default(true),
    maxOutlets: integer("max_outlets").notNull().default(1),
    maxStaff: integer("max_staff").notNull().default(5),
    maxMonthlyOrders: integer("max_monthly_orders").notNull().default(500),
    /** List of enabled module keys, e.g. ["ordering", "kitchen", "billing", "reports", "inventory"] */
    features: text("features").array().notNull().default(sql`'{}'::text[]`),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("plans_slug_uq").on(t.slug),
    check("plans_max_outlets_chk", sql`${t.maxOutlets} >= 1`),
    check("plans_max_staff_chk", sql`${t.maxStaff} >= 1`),
    check("plans_max_orders_chk", sql`${t.maxMonthlyOrders} >= 1`),
  ],
);

export const planPrices = pgTable(
  "plan_prices",
  {
    id: id(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    billingCycle: text("billing_cycle").notNull(),
    pricePaise: paise("price_paise").notNull(),
    currency: text("currency").notNull().default("INR"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    check("plan_prices_cycle_chk", sql`${t.billingCycle} in ('monthly', 'annual')`),
    uniqueIndex("plan_prices_plan_cycle_uq").on(t.planId, t.billingCycle),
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
 * Entitlement overrides (Tech_8.2.1).
 * Per-organization exceptions to standard plan limits or features.
 */
export const entitlementOverrides = pgTable(
  "entitlement_overrides",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    featureKey: text("feature_key").notNull(),
    limitValue: integer("limit_value"),
    enabled: boolean("enabled").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("entitlement_overrides_org_key_uq").on(t.organizationId, t.featureKey),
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
 * Global Feature Flags (Tech_8.1.2).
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
 * Per-organization feature flag overrides (Tech_8.1.2).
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
    /** Total charged, tax included. */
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

/**
 * Invoice numbers for Kaleva's own subscription invoices (Tech_8.3.4): gapless per financial year,
 * taken under a row lock. Not owned by a restaurant, so only jobs and the platform role touch it.
 */
export const serviceInvoiceSequences = pgTable(
  "service_invoice_sequences",
  {
    financialYear: text("financial_year").primaryKey(),
    lastSequence: integer("last_sequence").notNull().default(0),
    ...timestamps(),
  },
  () => [
    ...systemPolicies("service_invoice_sequences"),
    pgPolicy("service_invoice_sequences_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);
