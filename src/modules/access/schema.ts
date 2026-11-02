import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { branchPolicies, kalevaApp, platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";
import { stations } from "../stations/schema";
import { users } from "../identity/schema";
import { tables } from "../tables/schema";

/**
 * Access (Tech_1.4.2, Tech_1.5.1): permission sets, their items, staff assignments and
 * invitations. Every table carries `organization_id` and is scoped by row-level security.
 */
export const permissionSets = pgTable(
  "permission_sets",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** Limits such as a maximum discount percentage. Validated against the catalog on write. */
    limits: jsonb("limits").$type<Record<string, unknown>>().notNull().default({}),
    /** The template this set was copied from, for display only. Never a live link. */
    templateKey: text("template_key"),
    /** The permission keys this set grants. Validated against the catalog on write. */
    permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("permission_sets_org_name_uq").on(t.organizationId, sql`lower(${t.name})`),
    ...tenantPolicies("permission_sets"),
    ...platformReadPolicies("permission_sets"),
  ],
);

export const staffAssignments = pgTable(
  "staff_assignments",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // A set in use cannot be deleted until its people are moved (HLD_1.4.7).
    permissionSetId: uuid("permission_set_id")
      .notNull()
      .references(() => permissionSets.id, { onDelete: "restrict" }),
    allBranches: boolean("all_branches").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index("staff_assignments_org_user_idx").on(t.organizationId, t.userId),
    index("staff_assignments_set_idx").on(t.permissionSetId),
    ...tenantPolicies("staff_assignments"),
    ...platformReadPolicies("staff_assignments"),
  ],
);

export const staffAssignmentBranches = pgTable(
  "staff_assignment_branches",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => staffAssignments.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.assignmentId, t.branchId] }),
    // The outlet must belong to the same restaurant as the assignment.
    foreignKey({ name: "staff_assignment_branches_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("staff_assignment_branches_org_idx").on(t.organizationId),
    ...tenantPolicies("staff_assignment_branches"),
  ],
);

/** Kitchen counter scope: limits which tickets a person sees and updates (Tech_2.5.2). */
export const staffAssignmentStations = pgTable(
  "staff_assignment_stations",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => staffAssignments.id, { onDelete: "cascade" }),
    stationId: uuid("station_id").notNull(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.assignmentId, t.stationId] }),
    foreignKey({ name: "staff_assignment_stations_station_org_fk", columns: [t.stationId, t.organizationId], foreignColumns: [stations.id, stations.organizationId] }).onDelete("cascade"),
    index("staff_assignment_stations_org_idx").on(t.organizationId),
    ...tenantPolicies("staff_assignment_stations"),
  ],
);

/**
 * The waiter who looks after a table (issue #75). A table has at most one, so the table is the key. A call or bill request from it
 * is shown first to that waiter, and still to everyone else who can answer (the rule is in `orders/service-request-routing.ts`).
 * Cleared when the person leaves the outlet or loses the right to answer requests there.
 */
export const tableWaiterAssignments = pgTable(
  "table_waiter_assignments",
  {
    tableId: uuid("table_id").primaryKey(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // The table and the outlet must belong to the same restaurant: a row can never point at another restaurant's.
    foreignKey({ name: "table_waiter_assignments_table_org_fk", columns: [t.tableId, t.organizationId], foreignColumns: [tables.id, tables.organizationId] }).onDelete("cascade"),
    foreignKey({ name: "table_waiter_assignments_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("table_waiter_assignments_user_idx").on(t.userId, t.branchId),
    index("table_waiter_assignments_branch_idx").on(t.branchId),
    ...branchPolicies("table_waiter_assignments"),
    ...platformReadPolicies("table_waiter_assignments"),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    /** `admin` invitations carry no permission set: Admins hold every permission. */
    kind: text("kind").notNull().default("staff"),
    permissionSetId: uuid("permission_set_id").references(() => permissionSets.id, {
      onDelete: "restrict",
    }),
    allBranches: boolean("all_branches").notNull().default(false),
    branchIds: uuid("branch_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    stationIds: uuid("station_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** SHA-256 of the token that was emailed. The token itself is never stored. */
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("invitations_token_hash_uq").on(t.tokenHash),
    index("invitations_org_email_idx").on(t.organizationId, t.email),
    ...tenantPolicies("invitations"),
    // The accept page has no organisation yet: it proves itself with the emailed token.
    pgPolicy("invitations_by_token", {
      for: "all",
      to: kalevaApp,
      using: sql`token_hash = nullif(current_setting('app.invite_token_hash', true), '')`,
      withCheck: sql`token_hash = nullif(current_setting('app.invite_token_hash', true), '')`,
    }),
    // A verified sign-in finds the invitations sent to its own address and accepts them without a link.
    pgPolicy("invitations_by_email", {
      for: "all",
      to: kalevaApp,
      using: sql`lower(email) = nullif(current_setting('app.invite_email', true), '')`,
      withCheck: sql`lower(email) = nullif(current_setting('app.invite_email', true), '')`,
    }),
    ...platformReadPolicies("invitations"),
  ],
);

/**
 * The PIN a team member uses to take over a shared device (PRD section 2.1 C). One row per person and restaurant. Only a
 * salted hash is stored. Repeated wrong guesses lock the PIN for a while, so a four-digit PIN cannot be walked through.
 * Admins never have one: they sign in with their password.
 */
export const staffPins = pgTable(
  "staff_pins",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pinHash: text("pin_hash").notNull(),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    setBy: uuid("set_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("staff_pins_org_user_uq").on(t.organizationId, t.userId),
    ...tenantPolicies("staff_pins"),
  ],
);
