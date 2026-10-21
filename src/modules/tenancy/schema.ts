import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgPolicy,
  pgTable,
  text,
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
    ...timestamps(),
  },
  (t) => [
    check("organizations_outlet_mode_chk", sql`${t.outletMode} in ('single', 'multi')`),
    check(
      "organizations_status_chk",
      sql`${t.status} in ('active', 'suspended', 'pending_deletion')`,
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
    check("branches_status_chk", sql`${t.status} in ('active', 'archived')`),
    check("branches_cutoff_chk", sql`${t.businessDayCutoff} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
    ...tenantPolicies("branches"),
    ...platformReadPolicies("branches"),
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
export type MembershipRow = typeof organizationMemberships.$inferSelect;
