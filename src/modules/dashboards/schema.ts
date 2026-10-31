import { sql } from "drizzle-orm";
import { check, index, jsonb, pgPolicy, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { currentOrg, currentUser, kalevaApp, platformReadPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Custom dashboards (braindump A141). A dashboard is a name and an ordered list of widget choices. A `shared` dashboard is
 * read by everyone who holds the stakeholder overview and changed by Admins only; a `private` one is read and changed by the
 * person who made it. The policy repeats that rule in the database, so a mistake in the service cannot show a private
 * dashboard to someone else.
 */
export const DASHBOARD_VISIBILITY = ["shared", "private"] as const;
export type DashboardVisibility = (typeof DASHBOARD_VISIBILITY)[number];

export const dashboards = pgTable(
  "dashboards",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    visibility: text("visibility").notNull().default("private"),
    ownerUserId: uuid("owner_user_id").notNull(),
    widgets: jsonb("widgets").notNull().default(sql`'[]'::jsonb`),
    ...timestamps(),
  },
  (t) => [
    index("dashboards_org_idx").on(t.organizationId, t.visibility),
    check("dashboards_visibility_chk", sql`${t.visibility} in ('shared', 'private')`),
    check("dashboards_name_chk", sql`char_length(${t.name}) between 1 and 60`),
    check(
      "dashboards_widgets_chk",
      sql`jsonb_typeof(${t.widgets}) = 'array' and jsonb_array_length(${t.widgets}) <= 24`,
    ),
    pgPolicy("dashboards_tenant", {
      for: "all",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg} and (visibility = 'shared' or owner_user_id = ${currentUser})`,
      withCheck: sql`organization_id = ${currentOrg} and (visibility = 'shared' or owner_user_id = ${currentUser})`,
    }),
    ...platformReadPolicies("dashboards"),
  ],
);
