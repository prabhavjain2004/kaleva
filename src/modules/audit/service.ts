import { and, eq, gte, lt, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { redactValue } from "@/lib/observability/redact";
import { afterCursor, orderByNewest, pageQuerySchema, toPage, type Page } from "@/lib/pagination";
import { AppError } from "@/lib/errors";
import { AUDIT_ACTIONS, isAuditAction, type AuditAction } from "./catalog";
import { auditLogs } from "./schema";

/**
 * Audit logging (Tech_1.7.3). `audit(tx, entry)` runs inside the same transaction as the action it
 * records, so the two succeed or fail together. Values are redacted before they are stored. The
 * table is append-only for the runtime role.
 */
export type AuditEntry = {
  organizationId: string | null;
  branchId?: string | null;
  actor: { type: "staff" | "platform" | "customer" | "system"; id?: string | null };
  action: AuditAction;
  entity: { type: string; id?: string | null; name?: string | null };
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  requestId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
};

export async function audit(tx: Tx, entry: AuditEntry): Promise<string> {
  if (!isAuditAction(entry.action)) {
    throw new Error(`Unknown audit action: ${entry.action}. Add it to AUDIT_ACTIONS.`);
  }
  const [row] = await tx
    .insert(auditLogs)
    .values({
      organizationId: entry.organizationId,
      branchId: entry.branchId ?? null,
      actorType: entry.actor.type,
      actorId: entry.actor.id ?? null,
      action: entry.action,
      entityType: entry.entity.type,
      entityId: entry.entity.id ?? null,
      entityName: entry.entity.name ?? null,
      before: entry.before === undefined ? null : (redactValue(entry.before) as never),
      after: entry.after === undefined ? null : (redactValue(entry.after) as never),
      reason: entry.reason ?? null,
      requestId: entry.requestId ?? null,
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
    })
    .returning({ id: auditLogs.id });
  if (!row) throw new Error("Audit insert returned no row");
  return row.id;
}

export const auditFilterSchema = pageQuerySchema.extend({
  actorId: z.string().max(100).optional(),
  action: z.string().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type AuditFilter = z.infer<typeof auditFilterSchema>;

export type AuditRow = typeof auditLogs.$inferSelect & { actionLabel: string };

/** Lists audit rows for the organisation the transaction is scoped to (row-level security does the scoping). */
export async function listAuditLogs(
  tx: Tx,
  filter: AuditFilter,
): Promise<Page<AuditRow & { createdAt: Date }>> {
  const conditions: (SQL | undefined)[] = [
    afterCursor(auditLogs.occurredAt, auditLogs.id, filter.cursor),
  ];
  if (filter.actorId) conditions.push(eq(auditLogs.actorId, filter.actorId));
  if (filter.action) {
    if (!isAuditAction(filter.action)) throw AppError.validation("That action type is not known.");
    conditions.push(eq(auditLogs.action, filter.action));
  }
  if (filter.from) conditions.push(gte(auditLogs.occurredAt, filter.from));
  if (filter.to) conditions.push(lt(auditLogs.occurredAt, filter.to));
  const rows = await tx
    .select()
    .from(auditLogs)
    .where(and(...conditions.filter((c): c is SQL => c !== undefined)))
    .orderBy(...orderByNewest(auditLogs.occurredAt, auditLogs.id))
    .limit(filter.limit + 1);
  const mapped = rows.map((r) => ({
    ...r,
    createdAt: r.occurredAt,
    actionLabel: isAuditAction(r.action) ? AUDIT_ACTIONS[r.action] : r.action,
  }));
  return toPage(mapped, filter.limit);
}
