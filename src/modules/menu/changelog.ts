import type { Tx } from "@/lib/db";
import type { TenantContext } from "@/modules/access";
import { menuChangeLog } from "./schema";

/**
 * The readable history of menu changes (Tech_3.4.3). Called inside the transaction that makes the change,
 * so the two commit together. Only the fields that changed are stored.
 */
export type ChangeEntry = {
  entityType: "category" | "item" | "group" | "import" | "featured";
  entityId: string | null;
  entityName: string;
  action: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  branchId?: string | null;
};

export async function logChange(tx: Tx, ctx: TenantContext, entry: ChangeEntry): Promise<void> {
  await tx.insert(menuChangeLog).values({
    organizationId: ctx.orgId,
    entityType: entry.entityType,
    entityId: entry.entityId,
    entityName: entry.entityName.slice(0, 160),
    action: entry.action,
    before: entry.before ?? null,
    after: entry.after ?? null,
    actorId: ctx.userId,
    branchId: entry.branchId ?? null,
  });
}

/** Returns only the keys whose values differ, as `{ before, after }`, or null when nothing changed. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): { before: Record<string, unknown>; after: Record<string, unknown> } | null {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    const next = after[key];
    if (next === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(next)) {
      b[key] = before[key];
      a[key] = next;
    }
  }
  return Object.keys(a).length > 0 ? { before: b, after: a } : null;
}
