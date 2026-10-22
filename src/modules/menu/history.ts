import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { defineService } from "@/lib/http/pipeline";
import { afterCursor, orderByNewest, pageQuerySchema, toPage, type Page } from "@/lib/pagination";
import { branchesWith, forTenant, type TenantContext } from "@/modules/access";
import { getUsersByIds } from "@/modules/identity";
import { requireMenuView } from "./guard";
import { parseInput } from "./input";
import { menuChangeLog } from "./schema";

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

const LABELS: Record<string, string> = {
  created: "Added",
  updated: "Changed",
  renamed: "Renamed",
  deleted: "Deleted",
  published: "Published",
  unpublished: "Hidden from guests",
  reordered: "Changed the order",
  moved: "Moved",
  duplicated: "Copied",
  extras_added: "Added a group of extras",
  extras_removed: "Removed a group of extras",
  outlet_price: "Changed the price at one outlet",
  outlet_reset: "Went back to the restaurant default",
  hidden_at_outlet: "Hidden at one outlet",
  shown_at_outlet: "Shown at one outlet",
  sold_out: "Marked sold out",
  available_again: "Marked available again",
  sold_out_everywhere: "Marked sold out everywhere",
  available_again_everywhere: "Marked available everywhere",
  daily_reset_on: "Turned on the daily reset of sold out",
  daily_reset_off: "Turned off the daily reset of sold out",
  schedule_set: "Set when it is served",
  schedule_cleared: "Removed the serving times",
  imported: "Imported from a file",
  featured_changed: "Changed the featured dishes",
};

export function labelFor(action: string): string {
  return LABELS[action] ?? action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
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
        afterCursor(menuChangeLog.occurredAt, menuChangeLog.id, filter.cursor),
        filter.entityType ? eq(menuChangeLog.entityType, filter.entityType) : undefined,
        filter.entityId ? eq(menuChangeLog.entityId, filter.entityId) : undefined,
        reachable === "*"
          ? undefined
          : or(isNull(menuChangeLog.branchId), inArray(menuChangeLog.branchId, reachable)),
      ];
      return tx
        .select()
        .from(menuChangeLog)
        .where(and(...conditions.filter((c): c is SQL => c !== undefined)))
        .orderBy(...orderByNewest(menuChangeLog.occurredAt, menuChangeLog.id))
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
        entityType: r.entityType,
        entityId: r.entityId,
        entityName: r.entityName,
        action: r.action,
        label: labelFor(r.action),
        before: r.before,
        after: r.after,
        actorName: r.actorId ? (people.get(r.actorId)?.name ?? null) : null,
        branchId: r.branchId,
      })),
    };
  },
);
