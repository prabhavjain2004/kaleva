import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const EXPORT_KINDS = ["tenant_data", "report_csv"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const EXPORT_STATUSES = ["queued", "running", "ready", "failed", "expired"] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

/**
 * Large exports built by a job (Tech_7.4.2, Tech_8.6.2). The finished file waits here until the
 * link expires, then the job clears it. The file store is public (menu pictures) and an export
 * holds private data, so the finished file goes to the private file store and this row keeps only its key. A
 * deployment with no private store keeps the bytes in `content`, under a size cap (braindump A61).
 */
export const exportJobs = pgTable(
  "export_jobs",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").notNull(),
    kind: text("kind").notNull(),
    /** What was asked for, such as the report type, outlet and dates. */
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("queued"),
    fileName: text("file_name"),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes"),
    /** Where the finished file is when a private store is set up. Then `content` stays empty. */
    storageKey: text("storage_key"),
    /** The finished file, only when this deployment has no private store (braindump A61). */
    content: bytea("content"),
    error: text("error"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("export_jobs_org_idx").on(t.organizationId, t.createdAt),
    index("export_jobs_due_idx").on(t.status, t.createdAt),
    check("export_jobs_kind_chk", sql`${t.kind} in ('tenant_data', 'report_csv')`),
    check(
      "export_jobs_status_chk",
      sql`${t.status} in ('queued', 'running', 'ready', 'failed', 'expired')`,
    ),
    ...tenantPolicies("export_jobs"),
    ...systemPolicies("export_jobs"),
  ],
);
