import { asc, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { businessDate } from "@/lib/time";
import { type MenuItem, type ScheduleSet, schedulesActive } from "@/modules/pricing";
import { listBranchStationKeys } from "@/modules/stations";
import { effectiveRate, loadRateRows } from "@/modules/taxes";
import { getBranchDetails } from "@/modules/tenancy";
import { branchSettings } from "@/modules/tenancy/schema";
import { stillAvailable } from "./availability";
import { NO_TAX_RATE } from "./tax-names";
import {
  branchItemOverrides,
  branchModifierOverrides,
  itemModifierGroups,
  itemVariants,
  menuCategories,
  menuItems,
  menuSchedules,
  modifierGroups,
  modifiers,
} from "./schema";

/**
 * The one place that resolves outlet overrides (Tech_3.2.1, HLD_3.1.1). An outlet value that is set wins,
 * otherwise the restaurant value applies. Nothing else resolves overrides: the public page, the preview,
 * the staff order screen and the pricing engine all start from this function.
 *
 * It runs inside a transaction that is already scoped to the organisation, so it can only see one
 * restaurant. The result carries everything `priceCart` needs plus what a menu page shows.
 */
export type EffectiveItem = MenuItem & {
  categoryId: string;
  description: string | null;
  spiceLevel: number | null;
  allergens: string | null;
  prepMinutes: number | null;
  imageAssetId: string | null;
  sortOrder: number;
  /** The item's own status, before its categories are taken into account. */
  status: "draft" | "published";
  /** Sold out at this outlet right now (item level). Variants and extras carry their own flag. */
  soldOut: boolean;
  /** Inside its (and its categories') time windows at `at`. */
  inSchedule: boolean;
};

export type EffectiveCategory = {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  status: "draft" | "published";
  /** Published itself and so are its parents. */
  published: boolean;
  inSchedule: boolean;
};

export type EffectiveMenu = {
  branchId: string;
  at: Date;
  timezone: string;
  resetSoldOutDaily: boolean;
  categories: EffectiveCategory[];
  items: EffectiveItem[];
  /** Dishes held back because something is wrong with them, so the builder can say so. */
  problems: { itemId: string; problem: "tax_rate_missing" }[];
};

/**
 * The outlet value wins when it is set (HLD_3.1.1). An outlet "sold out" switch that has expired under the daily reset
 * means nothing any more, so the restaurant value applies again; it never turns a restaurant-wide "off" back on.
 */
function resolveAvailability(
  outletValue: boolean | null,
  outletSoldOutAt: Date | null,
  restaurantAvailable: boolean,
  reset: { daily: boolean; now: Date; timezone: string; cutoff: string },
): boolean {
  if (outletValue === null) return restaurantAvailable;
  if (outletValue) return true;
  return stillAvailable(false, outletSoldOutAt, reset) ? restaurantAvailable : false;
}

type WindowRow = { days: number[]; startMinute: number; endMinute: number };

function toSet(rows: readonly WindowRow[] | undefined): ScheduleSet {
  return (rows ?? []).map((r) => ({
    days: r.days,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
  }));
}

export async function loadEffectiveMenu(
  tx: Tx,
  branchId: string,
  at: Date = new Date(),
): Promise<EffectiveMenu> {
  const branch = await getBranchDetails(tx, branchId);
  if (!branch) throw AppError.notFound("We could not find that outlet.");
  const tz = branch.timezone;
  const cutoff = branch.businessDayCutoff;

  const [settings] = await tx
    .select()
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId))
    .limit(1);
  const resetSoldOutDaily = settings?.resetSoldOutDaily ?? false;
  const reset = { daily: resetSoldOutDaily, now: at, timezone: tz, cutoff };

  const cats = await tx.select().from(menuCategories).orderBy(asc(menuCategories.sortOrder));
  const items = await tx.select().from(menuItems).orderBy(asc(menuItems.sortOrder));
  const variants = await tx.select().from(itemVariants).orderBy(asc(itemVariants.sortOrder));
  const links = await tx
    .select()
    .from(itemModifierGroups)
    .orderBy(asc(itemModifierGroups.sortOrder));
  const groups = await tx.select().from(modifierGroups);
  const mods = await tx.select().from(modifiers).orderBy(asc(modifiers.sortOrder));
  const windows = await tx.select().from(menuSchedules);
  const itemOverrides = await tx
    .select()
    .from(branchItemOverrides)
    .where(eq(branchItemOverrides.branchId, branchId));
  const modOverrides = await tx
    .select()
    .from(branchModifierOverrides)
    .where(eq(branchModifierOverrides.branchId, branchId));
  const rateRows = await loadRateRows(tx);
  const stationKeys = await listBranchStationKeys(tx, branchId);

  const onDate = businessDate(at, tz, cutoff);
  const defaultStation = stationKeys.find((s) => s.isDefault)?.key ?? "kitchen";
  const knownStations = new Set(stationKeys.map((s) => s.key));

  const windowsByCategory = Map.groupBy(
    windows.filter((w) => w.categoryId !== null),
    (w) => w.categoryId as string,
  );
  const windowsByItem = Map.groupBy(
    windows.filter((w) => w.itemId !== null),
    (w) => w.itemId as string,
  );
  const catById = new Map(cats.map((c) => [c.id, c]));

  // Walk up the parent chain once per category.
  const chainCache = new Map<string, string[]>();
  const chainOf = (categoryId: string): string[] => {
    const cached = chainCache.get(categoryId);
    if (cached) return cached;
    const chain: string[] = [];
    let current = catById.get(categoryId);
    while (current && chain.length < 4) {
      chain.push(current.id);
      current = current.parentId ? catById.get(current.parentId) : undefined;
    }
    chainCache.set(categoryId, chain);
    return chain;
  };

  const categories: EffectiveCategory[] = cats.map((c) => {
    const chain = chainOf(c.id);
    const sets = chain.map((id) => toSet(windowsByCategory.get(id)));
    return {
      id: c.id,
      parentId: c.parentId,
      name: c.name,
      sortOrder: c.sortOrder,
      status: c.status as "draft" | "published",
      published: chain.every((id) => catById.get(id)?.status === "published"),
      inSchedule: schedulesActive(sets, at, tz),
    };
  });

  const overrideByItem = new Map(
    itemOverrides.filter((o) => o.variantId === null).map((o) => [o.itemId, o]),
  );
  const overrideByVariant = new Map(
    itemOverrides.filter((o) => o.variantId !== null).map((o) => [o.variantId as string, o]),
  );
  const overrideByModifier = new Map(modOverrides.map((o) => [o.modifierId, o]));
  const variantsByItem = Map.groupBy(variants, (v) => v.itemId);
  const linksByItem = Map.groupBy(links, (l) => l.itemId);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const modsByGroup = Map.groupBy(mods, (m) => m.groupId);

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const problems: EffectiveMenu["problems"] = [];
  const out: EffectiveItem[] = [];
  for (const item of items) {
    const category = categoryById.get(item.categoryId);
    const chain = chainOf(item.categoryId);
    const sets = [
      ...chain.map((id) => toSet(windowsByCategory.get(id))),
      toSet(windowsByItem.get(item.id)),
    ];
    const ov = overrideByItem.get(item.id);
    // The outlet value wins when it is set (HLD_3.1.1).
    const itemAvailable = resolveAvailability(
      ov?.available ?? null,
      ov?.soldOutAt ?? null,
      stillAvailable(item.available, item.soldOutAt, reset),
      reset,
    );

    const rate =
      item.taxRateName === NO_TAX_RATE
        ? { rateBp: 0 }
        : effectiveRate(rateRows, item.taxRateName, onDate);
    if (!rate) problems.push({ itemId: item.id, problem: "tax_rate_missing" });

    const itemVariantRows = variantsByItem.get(item.id) ?? [];
    out.push({
      id: item.id,
      name: item.name,
      categoryId: item.categoryId,
      description: item.description,
      spiceLevel: item.spiceLevel,
      allergens: item.allergens,
      prepMinutes: item.prepMinutes,
      imageAssetId: item.imageAssetId,
      sortOrder: item.sortOrder,
      status: item.status as "draft" | "published",
      // A dish with no usable tax rate is held back rather than priced with a guess.
      published: item.status === "published" && (category?.published ?? false) && rate !== null,
      hidden: ov?.hidden ?? false,
      available: itemAvailable,
      soldOut: !itemAvailable,
      schedules: sets,
      inSchedule: schedulesActive(sets, at, tz),
      taxRateBps: rate?.rateBp ?? 0,
      stationKey: knownStations.has(item.stationKey) ? item.stationKey : defaultStation,
      dietaryMark: item.dietaryMark as MenuItem["dietaryMark"],
      variants: itemVariantRows.map((v) => {
        const vo = overrideByVariant.get(v.id);
        const available = resolveAvailability(
          vo?.available ?? null,
          vo?.soldOutAt ?? null,
          stillAvailable(v.available, v.soldOutAt, reset),
          reset,
        );
        return {
          id: v.id,
          name: v.name,
          pricePaise: vo?.pricePaise ?? v.pricePaise,
          available,
        };
      }),
      modifierGroups: (linksByItem.get(item.id) ?? []).flatMap((l) => {
        const g = groupById.get(l.groupId);
        if (!g) return [];
        return [
          {
            id: g.id,
            name: g.name,
            minSelect: g.minSelect,
            maxSelect: g.maxSelect,
            modifiers: (modsByGroup.get(g.id) ?? []).map((m) => {
              const mo = overrideByModifier.get(m.id);
              return {
                id: m.id,
                name: m.name,
                priceDeltaPaise: m.priceDeltaPaise,
                available: resolveAvailability(
                  mo?.available ?? null,
                  mo?.soldOutAt ?? null,
                  stillAvailable(m.available, m.soldOutAt, reset),
                  reset,
                ),
              };
            }),
          },
        ];
      }),
    });
  }

  return { branchId, at, timezone: tz, resetSoldOutDaily, categories, items: out, problems };
}

/** What a guest can see: published, not hidden at this outlet, and inside its time windows. Sold-out dishes stay, marked. */
export function guestVisible(menu: EffectiveMenu): EffectiveMenu {
  const visibleCategories = menu.categories.filter((c) => c.published && c.inSchedule);
  const ids = new Set(visibleCategories.map((c) => c.id));
  return {
    ...menu,
    categories: visibleCategories,
    items: menu.items.filter(
      (i) => i.published && !i.hidden && i.inSchedule && ids.has(i.categoryId),
    ),
  };
}
