import type { Tx } from "@/lib/db";
import type { TenantContext } from "@/modules/access";
import { audit, type MenuChangeVerb } from "@/modules/audit";

/**
 * The readable history of menu changes (Tech_3.4.3). Called inside the transaction that makes the change,
 * so the two commit together. Only the fields that changed are stored. Each change is one row in the audit log
 * (action `menu.<verb>`, entity type `menu_<kind>`), so there is one place for who-did-what.
 */
export type ChangeEntry = {
  entityType: "category" | "item" | "group" | "import" | "featured";
  entityId: string | null;
  entityName: string;
  action: MenuChangeVerb;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  branchId?: string | null;
};

export async function logChange(tx: Tx, ctx: TenantContext, entry: ChangeEntry): Promise<void> {
  await audit(tx, {
    organizationId: ctx.orgId,
    branchId: entry.branchId ?? null,
    actor: { type: "staff", id: ctx.userId },
    action: `menu.${entry.action}`,
    entity: { type: `menu_${entry.entityType}`, id: entry.entityId, name: entry.entityName.slice(0, 160) },
    before: entry.before ?? undefined,
    after: entry.after ?? undefined,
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
