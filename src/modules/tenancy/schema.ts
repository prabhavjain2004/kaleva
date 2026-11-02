import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps } from "../../lib/db/columns";
import {
  currentOrg,
  currentUser,
  kalevaApp,
  kalevaPlatform,
  platformReadPolicies,
  systemPolicies,
  tenantPolicies,
} from "../../lib/db/rls";
import { sessions, users } from "../identity/schema";

/** Setup wizard state. Step statuses are `done`, `skipped` or absent (not reached). */
export type OnboardingState = {
  steps: Record<string, "done" | "skipped">;
  currentStep: string;
  startedAt: string;
  completedAt: string | null;
  /** The steps whose screen has been shown at least once, for the funnel (Tech_2.1.3). */
  viewed: string[];
  /** When a step was last completed or skipped. Used to say "Welcome back". */
  updatedAt: string;
};

/** One opening interval. A close time not after the open time ends the next day. Weekday 1 is Monday, 7 is Sunday. */
export type WeeklyHoursInterval = { weekday: number; opensAt: string; closesAt: string };

/** One date with its own times. On that date it replaces the weekly hours. `closed` means shut all day. */
export type SpecialHoursDay = { date: string; closed: boolean; opensAt: string | null; closesAt: string | null; note: string | null };

/**
 * Tenancy (Tech_1.2.1). An organisation is one restaurant business. It owns its outlets
 * (branches), memberships and everything below them. Row-level security scopes every table
 * here to the organisation set by the scoped data layer.
 */
export const organizations = pgTable(
  "organizations",
  {
    id: id(),
    name: text("name").notNull(),
    /** `single` hides the outlet layer in the interface. The data always has at least one branch. */
    outletMode: text("outlet_mode").notNull().default("single"),
    status: text("status").notNull().default("active"),
    /** Onboarding profile (Tech_2.1.1): each answer changes the setup. All optional, all editable later. */
    venueType: text("venue_type"),
    outletBand: text("outlet_band"),
    menuSameness: text("menu_sameness"),
    prepStyle: text("prep_style"),
    /** How guests get their order: `table`, `counter` or `both`. Empty means `table` (counter-service.md D1). */
    serviceStyle: text("service_style"),
    teamSize: text("team_size"),
    gstRegistered: boolean("gst_registered"),
    menuStart: text("menu_start"),
    /** Registration details shown on receipts (Tech_2.6.2). */
    legalName: text("legal_name"),
    gstin: text("gstin"),
    /** Set when the owner has made the tax decision (registered or not), for the go-live checklist. */
    taxDecisionAt: timestamp("tax_decision_at", { withTimezone: true }),
    /** Where the owner is in the setup wizard (Tech_2.1.1). Empty until onboarding starts. */
    onboarding: jsonb("onboarding").$type<OnboardingState>(),
    /** Back office settings shared by stock, purchasing and expenses. Manual write-offs and transfers may take stock below zero (Tech_9.1.3). */
    allowNegativeStock: boolean("allow_negative_stock").notNull().default(false),
    /** A purchase order above this needs an Admin to send it. Empty means no limit. */
    purchaseApprovalAbovePaise: paise("purchase_approval_above_paise"),
    /** An expense above this needs someone else to approve it. Empty means no limit. */
    expenseApprovalAbovePaise: paise("expense_approval_above_paise"),
    ...timestamps(),
  },
  (t) => [
    check("organizations_outlet_mode_chk", sql`${t.outletMode} in ('single', 'multi')`),
    check(
      "organizations_service_style_chk",
      sql`${t.serviceStyle} is null or ${t.serviceStyle} in ('table', 'counter', 'both')`,
    ),
    check(
      "organizations_status_chk",
      sql`${t.status} in ('active', 'suspended', 'pending_deletion', 'deleted')`,
    ),
    // The organisation is visible only as itself. Creation sets app.org_id to the new id first.
    pgPolicy("organizations_self", {
      for: "all",
      to: kalevaApp,
      using: sql`id = ${currentOrg}`,
      withCheck: sql`id = ${currentOrg}`,
    }),
    // A person can read the organisations they actively belong to, to choose between them.
    pgPolicy("organizations_member_read", {
      for: "select",
      to: kalevaApp,
      using: sql`exists (select 1 from organization_memberships m where m.organization_id = organizations.id and m.user_id = ${currentUser} and m.status = 'active')`,
    }),
    pgPolicy("organizations_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
    pgPolicy("organizations_platform_update", {
      for: "update",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

export const branches = pgTable(
  "branches",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    /** Business-day cut-off as HH:MM (Tech_0.7.6). */
    businessDayCutoff: text("business_day_cutoff").notNull().default("04:00"),
    /**
     * The outlet's part of every invoice number it issues: B1, B2, ... Set once when the outlet is created and never worked out
     * again, so an outlet that is archived or reordered cannot hand its code to another outlet (issue #62).
     */
    invoiceCode: text("invoice_code").notNull(),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    status: text("status").notNull().default("active"),
    ...timestamps(),
  },
  (t) => [
    index("branches_org_idx").on(t.organizationId),
    // Lets other tables point at an outlet together with its restaurant, so they cannot cross restaurants.
    unique("branches_id_org_uq").on(t.id, t.organizationId),
    // One GSTIN covers every outlet of a restaurant, so two outlets must never share an invoice code.
    uniqueIndex("branches_org_invoice_code_uq").on(t.organizationId, t.invoiceCode),
    check("branches_status_chk", sql`${t.status} in ('active', 'archived')`),
    check("branches_cutoff_chk", sql`${t.businessDayCutoff} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
    ...tenantPolicies("branches"),
    ...platformReadPolicies("branches"),
  ],
);

/**
 * Per-outlet settings (Tech_2.2.1). One row per outlet, created with it. Only Admins change the
 * confirmation switch and the tax mode, and every change is audited with the old and new value.
 */
export const branchSettings = pgTable(
  "branch_settings",
  {
    branchId: uuid("branch_id").primaryKey(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    /** "Staff confirm orders before they go to the kitchen". On by default (PRD_2.2.1). */
    orderConfirmationRequired: boolean("order_confirmation_required").notNull().default(true),
    confirmationTimeoutMinutes: integer("confirmation_timeout_minutes").notNull().default(5),
    /** Menu prices include tax (true) or tax is added at billing (false, the default). */
    pricesIncludeTax: boolean("prices_include_tax").notNull().default(false),
    staleSessionAlertHours: integer("stale_session_alert_hours").notNull().default(4),
    orderingEnabled: boolean("ordering_enabled").notNull().default(true),
    /** "Open now" switch. While on, the outlet counts as open whatever its hours say. Not copied to a new outlet. */
    openOverride: boolean("open_override").notNull().default(false),
    openOverrideSince: timestamp("open_override_since", { withTimezone: true }),
    /** Opening hours (Tech_2.2.2): several intervals per weekday. Validated by the app on every save. */
    weeklyHours: jsonb("weekly_hours").$type<WeeklyHoursInterval[]>().notNull().default(sql`'[]'::jsonb`),
    /** Special hours: one entry per date, for a festive night or a holiday. */
    specialHours: jsonb("special_hours").$type<SpecialHoursDay[]>().notNull().default(sql`'[]'::jsonb`),
    /** Whether sold-out switches reset at the start of the next business day. */
    resetSoldOutDaily: boolean("reset_sold_out_daily").notNull().default(false),
    /** Service charge (Tech_2.6.3). Off by default. Its tax treatment is unreviewed (HLD_2.6.2). */
    serviceChargeEnabled: boolean("service_charge_enabled").notNull().default(false),
    serviceChargeRateBp: integer("service_charge_rate_bp").notNull().default(0),
    serviceChargeTaxable: boolean("service_charge_taxable").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "branch_settings_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("branch_settings_org_idx").on(t.organizationId),
    check("branch_settings_timeout_chk", sql`${t.confirmationTimeoutMinutes} between 1 and 120`),
    check("branch_settings_stale_chk", sql`${t.staleSessionAlertHours} between 1 and 48`),
    check("branch_settings_service_charge_chk", sql`${t.serviceChargeRateBp} between 0 and 3000`),
    ...tenantPolicies("branch_settings"),
    ...platformReadPolicies("branch_settings"),
  ],
);

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    /** `admin` holds every permission in the organisation. `staff` holds permission sets through assignments. */
    kind: text("kind").notNull(),
    /** The Owner is one Admin, used only for subscription, ownership transfer and deletion (PRD_1.4.3). */
    isOwner: boolean("is_owner").notNull().default(false),
    status: text("status").notNull().default("active"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("memberships_user_org_uq").on(t.userId, t.organizationId),
    // Only one Owner per organisation.
    uniqueIndex("memberships_one_owner_uq")
      .on(t.organizationId)
      .where(sql`${t.isOwner}`),
    index("memberships_org_idx").on(t.organizationId),
    check("memberships_kind_chk", sql`${t.kind} in ('admin', 'staff')`),
    check("memberships_status_chk", sql`${t.status} in ('active', 'inactive')`),
    check("memberships_owner_chk", sql`not ${t.isOwner} or ${t.kind} = 'admin'`),
    // A person can list their own memberships (to choose a restaurant) before an organisation is active.
    pgPolicy("memberships_read", {
      for: "select",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg} or user_id = ${currentUser}`,
    }),
    // Changing memberships needs an organisation context.
    pgPolicy("memberships_insert", {
      for: "insert",
      to: kalevaApp,
      withCheck: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("memberships_update", {
      for: "update",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
      withCheck: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("memberships_delete", {
      for: "delete",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
    }),
    ...platformReadPolicies("organization_memberships"),
  ],
);

/**
 * The active organisation of a staff session, stored server-side (Tech_1.2.2). It is checked
 * against an active membership on every request, so it carries no authority by itself.
 */
export const sessionOrganizations = pgTable(
  "session_organizations",
  {
    sessionId: uuid("session_id")
      .primaryKey()
      .references(() => sessions.id, { onDelete: "cascade" }),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    ...timestamps(),
  },
  () => [
    // Only the owner of the session can read or change its active organisation.
    pgPolicy("session_organizations_owner", {
      for: "all",
      to: kalevaApp,
      using: sql`exists (select 1 from sessions s where s.id = session_id and s.user_id = ${currentUser})`,
      withCheck: sql`exists (select 1 from sessions s where s.id = session_id and s.user_id = ${currentUser})`,
    }),
  ],
);

export const COUNTER_KINDS = ["order_number", "order_token", "invoice", "purchase_order", "service_invoice"] as const;
export type CounterKind = (typeof COUNTER_KINDS)[number];

/**
 * Every running number the app hands out, in one table: the short order number and counter token per outlet and
 * business day, invoice numbers per outlet and financial year, purchase order numbers per restaurant, and Kaleva's own
 * invoice numbers per financial year (those belong to no restaurant, so their organisation is empty). `key` is built by
 * `counterKey` and is what the increment locks on. An increment is one upsert, so two requests can never get the same number.
 */
export const counters = pgTable(
  "counters",
  {
    key: text("key").primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id"),
    kind: text("kind").notNull(),
    /** The business date, financial year or empty, depending on the kind. */
    period: text("period").notNull().default(""),
    value: integer("value").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant. Rows with no outlet skip this check.
    foreignKey({ name: "counters_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("counters_org_idx").on(t.organizationId),
    check("counters_kind_chk", sql`${t.kind} in ('order_number', 'order_token', 'invoice', 'purchase_order', 'service_invoice')`),
    check("counters_value_chk", sql`${t.value} >= 0`),
    ...tenantPolicies("counters"),
    // Jobs and Kaleva's own invoice numbers work across restaurants.
    ...systemPolicies("counters"),
    // The platform role only ever needs Kaleva's own invoice numbers, which have no restaurant.
    pgPolicy("counters_platform", { for: "all", to: kalevaPlatform, using: sql`organization_id is null`, withCheck: sql`organization_id is null` }),
  ],
);

export type OrganizationRow = typeof organizations.$inferSelect;
export type BranchRow = typeof branches.$inferSelect;
export type BranchSettingsRow = typeof branchSettings.$inferSelect;
export type MembershipRow = typeof organizationMemberships.$inferSelect;
