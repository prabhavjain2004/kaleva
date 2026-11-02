import { and, eq, inArray, isNull, like, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { defineService } from "@/lib/http/pipeline";
import { afterCursor, orderByNewest, pageQuerySchema, toPage, type Page } from "@/lib/pagination";
import { branchesWith, forTenant, type TenantContext } from "@/modules/access";
import { getUsersByIds } from "@/modules/identity";
import { requireMenuView } from "./guard";
import { parseInput } from "./input";
import { auditLogs } from "@/modules/audit/schema";
import { MENU_CHANGE_LABELS } from "@/modules/audit";

/**
 * The history drawer (Tech_3.4.3, UX_3.4.2): who changed what and when, in plain words. Changes that apply to
 * one outlet are shown only to people who can see that outlet.
 */
export type HistoryEntry = {
  id: string;
  createdAt: Date;
  entityType: string;
  entityId: string | null;
  entityName: string;
  action: string;
  /** "Published", "Changed price", and so on. */
  label: string;
  before: unknown;
  after: unknown;
  actorName: string | null;
  branchId: string | null;
};

export function labelFor(action: string): string {
  return (MENU_CHANGE_LABELS as Record<string, string>)[action] ?? action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

const filterSchema = pageQuerySchema.extend({
  entityType: z.enum(["category", "item", "group", "import", "featured"]).optional(),
  entityId: z.string().max(64).optional(),
});
export type HistoryFilter = z.input<typeof filterSchema>;

export const listMenuHistory = defineService(
  "menu.listMenuHistory",
  async (ctx: TenantContext, raw: HistoryFilter = {}): Promise<Page<HistoryEntry>> => {
    requireMenuView(ctx);
    const filter = parseInput(filterSchema, raw);
    const reachable = branchesWith(ctx, "menu.view");
    const rows = await forTenant(ctx, async (tx) => {
      const conditions: (SQL | undefined)[] = [
        like(auditLogs.action, "menu.%"),
        afterCursor(auditLogs.occurredAt, auditLogs.id, filter.cursor),
        filter.entityType ? eq(auditLogs.entityType, `menu_${filter.entityType}`) : undefined,
        filter.entityId ? eq(auditLogs.entityId, filter.entityId) : undefined,
        reachable === "*"
          ? undefined
          : or(isNull(auditLogs.branchId), inArray(auditLogs.branchId, reachable)),
      ];
      return tx
        .select()
        .from(auditLogs)
        .where(and(...conditions.filter((c): c is SQL => c !== undefined)))
        .orderBy(...orderByNewest(auditLogs.occurredAt, auditLogs.id))
        .limit(filter.limit + 1);
    });
    const people = await getUsersByIds([
      ...new Set(rows.flatMap((r) => (r.actorId ? [r.actorId] : []))),
    ]);
    const page = toPage(
      rows.map((r) => ({ ...r, createdAt: r.occurredAt })),
      filter.limit,
    );
    return {
      nextCursor: page.nextCursor,
      items: page.items.map((r) => ({
        id: r.id,
        createdAt: r.occurredAt,
        entityType: r.entityType.replace(/^menu_/, ""),
        entityId: r.entityId,
        entityName: r.entityName ?? "",
        action: r.action.replace(/^menu\./, ""),
        label: labelFor(r.action.replace(/^menu\./, "")),
        before: r.before,
        after: r.after,
        actorName: r.actorId ? (people.get(r.actorId)?.name ?? null) : null,
        branchId: r.branchId,
      })),
    };
  },
);
