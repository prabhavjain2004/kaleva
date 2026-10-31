import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import {
  currentOrg,
  currentUser,
  kalevaApp,
  kalevaPlatform,
  platformReadPolicies,
  tenantPolicies,
} from "../../lib/db/rls";
import { sessions, users } from "../identity/schema";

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
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "branch_settings_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("branch_settings_org_idx").on(t.organizationId),
    check("branch_settings_timeout_chk", sql`${t.confirmationTimeoutMinutes} between 1 and 120`),
    check("branch_settings_stale_chk", sql`${t.staleSessionAlertHours} between 1 and 48`),
    ...tenantPolicies("branch_settings"),
    ...platformReadPolicies("branch_settings"),
  ],
);

/**
 * Opening hours (Tech_2.2.2): several intervals per weekday. An interval whose close time is not after its
 * open time ends the next day ("closes 1:00 am next day"). Weekday 1 is Monday, 7 is Sunday.
 */
export const branchHours = pgTable(
  "branch_hours",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    weekday: integer("weekday").notNull(),
    opensAt: text("opens_at").notNull(),
    closesAt: text("closes_at").notNull(),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "branch_hours_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("branch_hours_branch_idx").on(t.branchId, t.weekday),
    check("branch_hours_weekday_chk", sql`${t.weekday} between 1 and 7`),
    check("branch_hours_opens_chk", sql`${t.opensAt} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
    check("branch_hours_closes_chk", sql`${t.closesAt} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
    ...tenantPolicies("branch_hours"),
    ...platformReadPolicies("branch_hours"),
  ],
);

/**
 * Special hours: one date with its own times, for a festive night or a holiday. On that date the row replaces the
 * weekly hours. `closed` means shut all day, otherwise a close time not after the open time ends the next day.
 */
export const branchSpecialHours = pgTable(
  "branch_special_hours",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    /** Local date at the outlet, YYYY-MM-DD. */
    date: text("date").notNull(),
    closed: boolean("closed").notNull().default(false),
    opensAt: text("opens_at"),
    closesAt: text("closes_at"),
    note: text("note"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({ name: "branch_special_hours_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    unique("branch_special_hours_branch_date_uq").on(t.branchId, t.date),
    index("branch_special_hours_org_idx").on(t.organizationId),
    check("branch_special_hours_date_chk", sql`${t.date} ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'`),
    check(
      "branch_special_hours_times_chk",
      sql`(${t.closed} and ${t.opensAt} is null and ${t.closesAt} is null) or (not ${t.closed} and ${t.opensAt} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ${t.closesAt} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ${t.opensAt} <> ${t.closesAt})`,
    ),
    ...tenantPolicies("branch_special_hours"),
    ...platformReadPolicies("branch_special_hours"),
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

export type OrganizationRow = typeof organizations.$inferSelect;
export type BranchRow = typeof branches.$inferSelect;
export type BranchSettingsRow = typeof branchSettings.$inferSelect;
export type BranchHoursRow = typeof branchHours.$inferSelect;
export type BranchSpecialHoursRow = typeof branchSpecialHours.$inferSelect;
export type MembershipRow = typeof organizationMemberships.$inferSelect;
