import { sql } from "drizzle-orm";
import { index, jsonb, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { id } from "../../lib/db/columns";
import { currentOrg, kalevaApp, kalevaPlatform } from "../../lib/db/rls";

/**
 * The audit log (Tech_1.7.1). Append-only: the runtime role has INSERT and SELECT only, with
 * UPDATE, DELETE and TRUNCATE revoked (see grantStatements in src/lib/db/admin.ts). Platform
 * actions that belong to no organisation have a null `organization_id` and are visible only
 * to the platform role.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    organizationId: uuid("organization_id"),
    branchId: uuid("branch_id"),
    /** staff | platform | customer | system */
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    /** Dot-separated, for example `permission_set.updated`. Listed in AUDIT_ACTIONS. */
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    /** A short readable name of the thing, so the history still makes sense after it is deleted (menu changes). */
    entityName: text("entity_name"),
    /** Old and new values with personal data redacted. */
    before: jsonb("before").$type<unknown>(),
    after: jsonb("after").$type<unknown>(),
    reason: text("reason"),
    requestId: text("request_id"),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("audit_logs_org_time_idx").on(t.organizationId, t.occurredAt),
    index("audit_logs_action_idx").on(t.action),
    index("audit_logs_actor_idx").on(t.actorId),
    pgPolicy("audit_logs_tenant_read", {
      for: "select",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("audit_logs_tenant_insert", {
      for: "insert",
      to: kalevaApp,
      // Platform actions may carry a null organisation when no tenant is involved.
      withCheck: sql`organization_id = ${currentOrg} or (organization_id is null and actor_type = 'platform')`,
    }),
    pgPolicy("audit_logs_platform", {
      for: "all",
      to: kalevaPlatform,
      // The platform sees what platform actors did, and a restaurant's rows only inside a live grant.
      using: sql`actor_type = 'platform' or organization_id = ${currentOrg}`,
      withCheck: sql`actor_type = 'platform'`,
    }),
  ],
);
