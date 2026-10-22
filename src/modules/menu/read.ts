import { asc } from "drizzle-orm";
import { defineService } from "@/lib/http/pipeline";
import { forTenant, type TenantContext } from "@/modules/access";
import { listStationKeys } from "@/modules/stations";
import { listTaxRateNames } from "@/modules/taxes";
import { requireMenuView } from "./guard";
import { withNoTax } from "./tax-names";
import {
  itemModifierGroups,
  itemVariants,
  menuCategories,
  menuItems,
  menuSchedules,
  modifierGroups,
  modifiers,
} from "./schema";
import {
  categoryView,
  groupView,
  itemView,
  modifierView,
  variantView,
  type CategoryView,
  type GroupView,
  type ItemView,
} from "./views";

/** The time windows of one category or dish. */
export type ScheduleView = {
  categoryId: string | null;
  itemId: string | null;
  windows: { days: number[]; startMinute: number; endMinute: number }[];
};

export type BuilderMenu = {
  schedules: ScheduleView[];
  categories: CategoryView[];
  items: ItemView[];
  groups: GroupView[];
};

/**
 * Everything the menu builder needs in one read: the catalogue as the organisation defines it (not
 * what one outlet sells; see `loadEffectiveMenu` for that). Four queries, whatever the menu size.
 */
export const getBuilderMenu = defineService(
  "menu.getBuilderMenu",
  async (ctx: TenantContext): Promise<BuilderMenu> => {
    requireMenuView(ctx);
    return forTenant(ctx, async (tx) => {
      // One connection per transaction, so the reads run one after another.
      const cats = await tx
        .select()
        .from(menuCategories)
        .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name));
      const items = await tx
        .select()
        .from(menuItems)
        .orderBy(asc(menuItems.sortOrder), asc(menuItems.name));
      const variants = await tx.select().from(itemVariants).orderBy(asc(itemVariants.sortOrder));
      const links = await tx
        .select()
        .from(itemModifierGroups)
        .orderBy(asc(itemModifierGroups.sortOrder));
      const groups = await tx
        .select()
        .from(modifierGroups)
        .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.name));
      const mods = await tx.select().from(modifiers).orderBy(asc(modifiers.sortOrder));
      const windows = await tx.select().from(menuSchedules);
      const variantsByItem = Map.groupBy(variants.map(variantViewWithItem), (v) => v.itemId);
      const linksByItem = Map.groupBy(links, (l) => l.itemId);
      const modsByGroup = Map.groupBy(mods, (m) => m.groupId);
      const usage = new Map<string, number>();
      for (const l of links) usage.set(l.groupId, (usage.get(l.groupId) ?? 0) + 1);
      const schedules = [
        ...Map.groupBy(windows, (w) => `${w.categoryId ?? ""}|${w.itemId ?? ""}`).values(),
      ].map((group) => ({
        categoryId: group[0]?.categoryId ?? null,
        itemId: group[0]?.itemId ?? null,
        windows: group.map((w) => ({
          days: w.days,
          startMinute: w.startMinute,
          endMinute: w.endMinute,
        })),
      }));
      return {
        schedules,
        categories: cats.map(categoryView),
        items: items.map((i) =>
          itemView(
            i,
            (variantsByItem.get(i.id) ?? []).map((v) => v.view),
            (linksByItem.get(i.id) ?? []).map((l) => l.groupId),
          ),
        ),
        groups: groups.map((g) =>
          groupView(g, (modsByGroup.get(g.id) ?? []).map(modifierView), usage.get(g.id) ?? 0),
        ),
      };
    });
  },
);

function variantViewWithItem(v: typeof itemVariants.$inferSelect) {
  return { itemId: v.itemId, view: variantView(v) };
}

/** Counts for the category list (UX_3.1.1 shows "Starters (12)"). */
export function countItemsByCategory(items: readonly ItemView[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.categoryId, (counts.get(i.categoryId) ?? 0) + 1);
  return counts;
}

export type MenuLookups = { taxRateNames: string[]; stationKeys: string[] };

/** The choices the dish editor offers for tax rate and kitchen counter (UX_3.1.2). */
export const getMenuLookups = defineService(
  "menu.getMenuLookups",
  async (ctx: TenantContext): Promise<MenuLookups> => {
    requireMenuView(ctx);
    return forTenant(ctx, async (tx) => ({
      taxRateNames: withNoTax(await listTaxRateNames(tx)),
      stationKeys: await listStationKeys(tx),
    }));
  },
);
