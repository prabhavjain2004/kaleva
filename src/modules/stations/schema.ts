import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

/**
 * Preparation stations, shown to people as "kitchen counters" (Tech_2.5.1). Menu items name a station
 * key, and each outlet maps keys to its own stations, so one menu can serve outlets laid out
 * differently. Every outlet has exactly one default station. A single-counter outlet only ever has that one.
 */
export const stations = pgTable(
  "stations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    /** Lowercase code that menu items point to, for example `kitchen`, `bar`, `dosa`. */
    key: text("key").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "stations_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    unique("stations_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("stations_branch_key_uq").on(t.branchId, t.key),
    uniqueIndex("stations_one_default_uq")
      .on(t.branchId)
      .where(sql`${t.isDefault}`),
    index("stations_org_idx").on(t.organizationId),
    check("stations_key_chk", sql`${t.key} ~ '^[a-z][a-z0-9_]{0,23}$'`),
    ...branchPolicies("stations"),
    ...platformReadPolicies("stations"),
  ],
);
