import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgPolicy, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, createdAtOnly, organizationId, timestamps } from "../../lib/db/columns";
import { branchPolicies, kalevaApp, platformReadPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

/** Areas group tables: indoor, rooftop, garden (Tech_2.4.1). */
export const areas = pgTable(
  "areas",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "areas_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    unique("areas_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("areas_branch_name_uq").on(t.branchId, sql`lower(${t.name})`),
    index("areas_org_idx").on(t.organizationId),
    ...branchPolicies("areas"),
    ...platformReadPolicies("areas"),
  ],
);

/** A seat group in an outlet with its own QR code. A disabled table accepts no new sessions or orders. */
export const tables = pgTable(
  "tables",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    seats: integer("seats").notNull().default(4),
    status: text("status").notNull().default("enabled"),
    /**
     * `table` is a real seat group with a QR code. `walk_up` and `takeaway` are hidden service points, one of each per
     * outlet, that staff-placed orders without a table belong to. They never show in the tables list and have no QR.
     */
    kind: text("kind").notNull().default("table"),
    /**
     * Set when a session on this table ends, cleared when staff tap Cleaned or the next session starts (issue #80). Staff only: a table
     * that needs cleaning still takes a QR scan and an order. Null for a table never used, and for the hidden counter rows.
     */
    needsCleaningSince: timestamp("needs_cleaning_since", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "tables_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    unique("tables_id_org_uq").on(t.id, t.organizationId),
    check("tables_kind_chk", sql`${t.kind} in ('table', 'walk_up', 'takeaway')`),
    // At most one hidden service point of each kind per outlet.
    uniqueIndex("tables_branch_service_point_uq")
      .on(t.branchId, t.kind)
      .where(sql`${t.kind} <> 'table'`),
    uniqueIndex("tables_branch_label_uq").on(t.branchId, sql`lower(${t.label})`),
    index("tables_org_idx").on(t.organizationId),
    index("tables_area_idx").on(t.areaId),
    check("tables_status_chk", sql`${t.status} in ('enabled', 'disabled')`),
    check("tables_seats_chk", sql`${t.seats} between 1 and 100`),
    ...branchPolicies("tables"),
    ...platformReadPolicies("tables"),
  ],
);

/**
 * QR credentials (Tech_2.4.2). The token is random and long. Lookup is by its SHA-256 hash. An encrypted copy
 * lets an Admin download the same QR again without rotating it. A QR identifies a place, not a person.
 */
export const qrCredentials = pgTable(
  "qr_credentials",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    tableId: uuid("table_id")
      .notNull()
      .references(() => tables.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    tokenEncrypted: text("token_encrypted").notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    replacedBy: uuid("replaced_by"),
    ...createdAtOnly(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "qr_credentials_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    uniqueIndex("qr_credentials_hash_uq").on(t.tokenHash),
    // At most one live credential per table.
    uniqueIndex("qr_credentials_one_live_uq")
      .on(t.tableId)
      .where(sql`${t.revokedAt} is null`),
    index("qr_credentials_org_idx").on(t.organizationId),
    // A scan can read exactly the credential whose hash it presents, and nothing else, before it knows the restaurant (Tech_4.4.1).
    pgPolicy("qr_credentials_scan_lookup", {
      for: "select",
      to: kalevaApp,
      using: sql`${t.tokenHash} = nullif(current_setting('app.qr_token_hash', true), '')`,
    }),
    ...branchPolicies("qr_credentials"),
    ...platformReadPolicies("qr_credentials"),
  ],
);
