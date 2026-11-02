import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { bills } from "../billing/schema";
import { customerUsers } from "../identity/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * Customer CRM and loyalty (Tech_9.4, PRD_9.4, UX_9.4). Guest records belong to one restaurant
 * (Tech_9.4.1). A visit is linked to a guest only through a phone number the guest has *verified*, and
 * phone verification is not built yet (PRD_9.8), so nothing here matches or merges guests by phone by
 * itself. Staff add guests by hand, with the guest's consent recorded.
 */
export const orgCustomers = pgTable(
  "org_customers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name"),
    /** AES-256-GCM, never plain text. Shown masked unless the person may see full numbers. */
    phone: text("phone"),
    phoneHash: text("phone_hash").notNull(),
    phoneLast4: text("phone_last4"),
    /** False until phone verification exists. Only a verified number may link visits (Tech_9.4.2). */
    phoneVerified: boolean("phone_verified").notNull().default(false),
    notes: text("notes"),
    visitCount: integer("visit_count").notNull().default(0),
    totalSpendPaise: paise("total_spend_paise").notNull().default(0),
    loyaltyBalance: integer("loyalty_balance").notNull().default(0),
    lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique("org_customers_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("org_customers_phone_hash_uq").on(t.organizationId, t.phoneHash),
    index("org_customers_last_visit_idx").on(t.organizationId, t.lastVisitAt),
    check("org_customers_balance_chk", sql`${t.loyaltyBalance} >= 0`),
    ...tenantPolicies("org_customers"),
    ...platformReadPolicies("org_customers"),
  ],
);

/**
 * Which guest record a customer's Google account belongs to at one restaurant (issue #76). It is made only by staff: when they attach a
 * paid bill to a guest and exactly one Google account ordered at that table, that account is linked to the guest. A phone number the
 * customer typed never links anything, because it is unverified (HLD_4.5.3). The link lets the guest see "Welcome back" and their
 * points on the next visit, and the guest can remove it with "Forget me". Removing it never touches the guest record or any bill.
 */
export const customerAccountLinks = pgTable(
  "customer_account_links",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    customerUserId: uuid("customer_user_id")
      .notNull()
      .references(() => customerUsers.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull(),
    /** The bill staff attached when the link was made, kept so it can be traced. */
    billId: uuid("bill_id").references(() => bills.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "customer_account_links_customer_org_fk",
      columns: [t.customerId, t.organizationId],
      foreignColumns: [orgCustomers.id, orgCustomers.organizationId],
    }).onDelete("cascade"),
    // One guest record per Google account at a restaurant. A cookie or account from another restaurant never matches.
    uniqueIndex("customer_account_links_org_user_uq").on(t.organizationId, t.customerUserId),
    index("customer_account_links_customer_idx").on(t.customerId),
    ...tenantPolicies("customer_account_links"),
    ...platformReadPolicies("customer_account_links"),
  ],
);

export const CONSENT_PURPOSES = ["marketing_sms", "marketing_whatsapp", "marketing_email", "receipt_whatsapp", "loyalty"] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** Consent is explicit and revocable. Each change is a new row; the latest row for a purpose is what counts. */
export const customerConsents = pgTable(
  "customer_consents",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull(),
    purpose: text("purpose").notNull(),
    granted: boolean("granted").notNull(),
    source: text("source").notNull().default("staff_entry"),
    recordedById: uuid("recorded_by_id"),
    /** Legacy from the first schema. Unused: a change is a new row now. Kept so the migration only adds. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "customer_consents_customer_org_fk",
      columns: [t.customerId, t.organizationId],
      foreignColumns: [orgCustomers.id, orgCustomers.organizationId],
    }).onDelete("cascade"),
    index("customer_consents_customer_idx").on(t.customerId, t.purpose, t.createdAt),
    check(
      "customer_consents_purpose_chk",
      sql`${t.purpose} in ('marketing_sms', 'marketing_whatsapp', 'marketing_email', 'receipt_whatsapp', 'loyalty')`,
    ),
    ...tenantPolicies("customer_consents"),
    ...platformReadPolicies("customer_consents"),
  ],
);

export const LOYALTY_REASONS = ["order_earned", "reward_redeemed", "manual_adjustment", "bonus"] as const;

/** The points ledger. Append-only: the balance on the guest row is kept in step in the same transaction. */
export const loyaltyLedgers = pgTable(
  "loyalty_ledgers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull(),
    pointsChange: integer("points_change").notNull(),
    reason: text("reason").notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    note: text("note"),
    createdById: uuid("created_by_id"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "loyalty_ledgers_customer_org_fk",
      columns: [t.customerId, t.organizationId],
      foreignColumns: [orgCustomers.id, orgCustomers.organizationId],
    }).onDelete("cascade"),
    index("loyalty_ledgers_customer_idx").on(t.customerId, t.createdAt),
    // A bill earns points once, however many times it is attempted.
    uniqueIndex("loyalty_ledgers_bill_once_uq")
      .on(t.customerId, t.referenceType, t.referenceId, t.reason)
      .where(sql`${t.reason} = 'order_earned'`),
    check("loyalty_ledgers_change_chk", sql`${t.pointsChange} <> 0`),
    check(
      "loyalty_ledgers_reason_chk",
      sql`${t.reason} in ('order_earned', 'reward_redeemed', 'manual_adjustment', 'bonus', 'refund_reversed')`,
    ),
    ...tenantPolicies("loyalty_ledgers"),
    ...platformReadPolicies("loyalty_ledgers"),
  ],
);

/** "Give 1 point for every Rs 100" (UX_9.4.2). One row per restaurant. */
export const loyaltyRules = pgTable(
  "loyalty_rules",
  {
    organizationId: organizationId()
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    pointsPerBlock: integer("points_per_block").notNull().default(1),
    blockPaise: paise("block_paise").notNull().default(10000),
    /** What one point is worth when it is redeemed against a bill. */
    pointValuePaise: paise("point_value_paise").notNull().default(100),
    minRedeemPoints: integer("min_redeem_points").notNull().default(10),
    ...timestamps(),
  },
  (t) => [
    check("loyalty_rules_positive_chk", sql`${t.pointsPerBlock} > 0 and ${t.blockPaise} > 0 and ${t.pointValuePaise} > 0 and ${t.minRedeemPoints} > 0`),
    ...tenantPolicies("loyalty_rules"),
    ...platformReadPolicies("loyalty_rules"),
  ],
);

export const COUPON_TYPES = ["percent", "amount"] as const;

/** A code the cashier can apply to a bill. All limits are checked on the server when it is applied. */
export const coupons = pgTable(
  "coupons",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    description: text("description"),
    type: text("type").notNull(),
    /** Basis points for `percent` (1000 = 10%), paise for `amount`. */
    value: integer("value").notNull(),
    minBillPaise: paise("min_bill_paise").notNull().default(0),
    validFrom: date("valid_from", { mode: "string" }),
    validTo: date("valid_to", { mode: "string" }),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    unique("coupons_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("coupons_org_code_uq").on(t.organizationId, sql`upper(${t.code})`),
    check("coupons_type_chk", sql`${t.type} in ('percent', 'amount')`),
    check("coupons_value_chk", sql`${t.value} > 0 and (${t.type} <> 'percent' or ${t.value} <= 10000)`),
    check("coupons_uses_chk", sql`${t.usedCount} >= 0 and (${t.maxUses} is null or ${t.usedCount} <= ${t.maxUses})`),
    ...tenantPolicies("coupons"),
    ...platformReadPolicies("coupons"),
  ],
);

/** Which coupon was applied to which bill. A bill takes a coupon once. */
export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    couponId: uuid("coupon_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    discountPaise: paise("discount_paise").notNull(),
    redeemedById: uuid("redeemed_by_id").notNull(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "coupon_redemptions_coupon_org_fk",
      columns: [t.couponId, t.organizationId],
      foreignColumns: [coupons.id, coupons.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "coupon_redemptions_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("coupon_redemptions_bill_uq").on(t.billId),
    ...branchPolicies("coupon_redemptions"),
    ...platformReadPolicies("coupon_redemptions"),
  ],
);

/** A guest's rating of a visit, given from the receipt link. One per bill. */
export const guestFeedback = pgTable(
  "guest_feedback",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "guest_feedback_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("guest_feedback_bill_uq").on(t.billId),
    index("guest_feedback_branch_idx").on(t.branchId, t.createdAt),
    check("guest_feedback_rating_chk", sql`${t.rating} between 1 and 5`),
    ...branchPolicies("guest_feedback"),
    ...platformReadPolicies("guest_feedback"),
  ],
);

/**
 * A paid bill that staff attached to a guest. Visits, spend and points follow from this link, once per
 * bill. It is a person's decision, not a phone match: unverified numbers never link visits (Tech_9.4.2).
 */
export const customerBillLinks = pgTable(
  "customer_bill_links",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    customerId: uuid("customer_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    spendPaise: paise("spend_paise").notNull(),
    pointsAwarded: integer("points_awarded").notNull().default(0),
    linkedById: uuid("linked_by_id").notNull(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "customer_bill_links_customer_org_fk",
      columns: [t.customerId, t.organizationId],
      foreignColumns: [orgCustomers.id, orgCustomers.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "customer_bill_links_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("customer_bill_links_bill_uq").on(t.billId),
    index("customer_bill_links_customer_idx").on(t.customerId),
    ...branchPolicies("customer_bill_links"),
    ...platformReadPolicies("customer_bill_links"),
  ],
);
