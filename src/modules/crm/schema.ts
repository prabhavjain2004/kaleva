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
import { kalevaPlatform, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Customer CRM and Loyalty (Tech_9.4, PRD_9.4, UX_9.4).
 * Strictly scoped per-restaurant: `org_customers` belong to one organisation.
 * A global table of phone identities is never exposed to restaurants (`Tech_9.4.1`).
 */
export const orgCustomers = pgTable(
  "org_customers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name"),
    phone: text("phone"),
    phoneHash: text("phone_hash").notNull(),
    visitCount: integer("visit_count").notNull().default(0),
    totalSpendPaise: paise("total_spend_paise").notNull().default(0),
    loyaltyBalance: integer("loyalty_balance").notNull().default(0),
    lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("org_customers_phone_hash_uq").on(t.organizationId, t.phoneHash),
    index("org_customers_last_visit_idx").on(t.organizationId, t.lastVisitAt),
    ...tenantPolicies("org_customers"),
    pgPolicy("org_customers_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);

export const customerConsents = pgTable(
  "customer_consents",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => orgCustomers.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(), // 'marketing_sms' | 'receipt_whatsapp' | 'loyalty'
    granted: boolean("granted").notNull().default(true),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    source: text("source").notNull().default("qr_session"),
    ...timestamps(),
  },
  (t) => [
    index("customer_consents_customer_idx").on(t.customerId, t.purpose),
    ...tenantPolicies("customer_consents"),
    pgPolicy("customer_consents_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);

export const loyaltyLedgers = pgTable(
  "loyalty_ledgers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => orgCustomers.id, { onDelete: "cascade" }),
    pointsChange: integer("points_change").notNull(),
    reason: text("reason").notNull(), // 'order_earned' | 'reward_redeemed' | 'manual_adjustment' | 'bonus'
    referenceType: text("reference_type"), // 'order' | 'manual'
    referenceId: text("reference_id"),
    note: text("note"),
    ...timestamps(),
  },
  (t) => [
    index("loyalty_ledgers_customer_idx").on(t.customerId, t.createdAt),
    ...tenantPolicies("loyalty_ledgers"),
    pgPolicy("loyalty_ledgers_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);
