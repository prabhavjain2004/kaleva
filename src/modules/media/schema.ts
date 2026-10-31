import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId } from "../../lib/db/columns";
import { platformReadPolicies, systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Uploaded images (Tech_3.3.1). One row per distinct picture per restaurant: the same bytes uploaded twice
 * give the same row. Other tables point at an asset with a foreign key that also names the organisation, so
 * a restaurant can never show another restaurant's file, and the cleanup job can tell what is still in use
 * simply by asking the database to delete it (a referenced asset refuses, Tech_3.3.3).
 */
export const mediaAssets = pgTable(
  "media_assets",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    /** Storage key, `org/{organizationId}/{purpose}/{hash}.webp`. */
    key: text("key").notNull(),
    url: text("url").notNull(),
    contentType: text("content_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: integer("bytes").notNull(),
    /** SHA-256 of the stored bytes, hex. */
    contentHash: text("content_hash").notNull(),
    purpose: text("purpose").notNull(),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("media_assets_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("media_assets_org_hash_uq").on(t.organizationId, t.contentHash),
    index("media_assets_created_idx").on(t.createdAt),
    check("media_assets_purpose_chk", sql`${t.purpose} in ('menu', 'brand')`),
    check("media_assets_size_chk", sql`${t.bytes} between 1 and 5242880`),
    check("media_assets_dims_chk", sql`${t.width} > 0 and ${t.height} > 0`),
    ...tenantPolicies("media_assets"),
    // The cleanup job sweeps every restaurant (Tech_3.3.3).
    ...systemPolicies("media_assets"),
    ...platformReadPolicies("media_assets"),
  ],
);

/**
 * Pictures that must stay private, such as the photo of a receipt on an expense (braindump A63). The file lives in the
 * private store and is only ever read back by the app after a permission check, so there is no public address here.
 * Nothing points at a row with a foreign key (an expense keeps its own copy of the id), so the cleanup job finds
 * the unused ones by asking the owning tables (see `cleanupUnusedReceipts`).
 */
export const privateFiles = pgTable(
  "private_files",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    /** Storage key, `org/{organizationId}/receipts/{id}.webp`. */
    key: text("key").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    purpose: text("purpose").notNull(),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("private_files_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("private_files_key_uq").on(t.key),
    index("private_files_created_idx").on(t.createdAt),
    check("private_files_purpose_chk", sql`${t.purpose} in ('receipt')`),
    check("private_files_size_chk", sql`${t.bytes} between 1 and 5242880`),
    ...tenantPolicies("private_files"),
    // The cleanup job and tenant deletion sweep every restaurant.
    ...systemPolicies("private_files"),
    ...platformReadPolicies("private_files"),
  ],
);
