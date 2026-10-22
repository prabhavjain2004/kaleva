import type { MenuStatus } from "./schema";
import type { itemVariants, menuCategories, menuItems, modifierGroups, modifiers } from "./schema";

/** Shapes the builder and the server share. Money is integer paise. */
export type CategoryView = {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  status: MenuStatus;
};

export type VariantView = {
  id: string;
  name: string;
  pricePaise: number;
  isDefault: boolean;
  available: boolean;
  sortOrder: number;
};

export type ItemView = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  dietaryMark: "veg" | "non_veg" | "egg";
  spiceLevel: number | null;
  allergens: string | null;
  prepMinutes: number | null;
  taxRateName: string;
  stationKey: string;
  imageAssetId: string | null;
  sortOrder: number;
  status: MenuStatus;
  available: boolean;
  variants: VariantView[];
  /** Extras groups attached to this item, in display order. */
  groupIds: string[];
};

export type ModifierView = {
  id: string;
  name: string;
  priceDeltaPaise: number;
  available: boolean;
  sortOrder: number;
};

export type GroupView = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number | null;
  sortOrder: number;
  modifiers: ModifierView[];
  /** How many dishes use this group, so editing a shared group can say so. */
  itemCount: number;
};

export function categoryView(r: typeof menuCategories.$inferSelect): CategoryView {
  return {
    id: r.id,
    parentId: r.parentId,
    name: r.name,
    sortOrder: r.sortOrder,
    status: r.status as MenuStatus,
  };
}

export function variantView(r: typeof itemVariants.$inferSelect): VariantView {
  return {
    id: r.id,
    name: r.name,
    pricePaise: r.pricePaise,
    isDefault: r.isDefault,
    available: r.available,
    sortOrder: r.sortOrder,
  };
}

export function itemView(
  r: typeof menuItems.$inferSelect,
  variants: VariantView[],
  groupIds: string[],
): ItemView {
  return {
    id: r.id,
    categoryId: r.categoryId,
    name: r.name,
    description: r.description,
    dietaryMark: r.dietaryMark as ItemView["dietaryMark"],
    spiceLevel: r.spiceLevel,
    allergens: r.allergens,
    prepMinutes: r.prepMinutes,
    taxRateName: r.taxRateName,
    stationKey: r.stationKey,
    imageAssetId: r.imageAssetId,
    sortOrder: r.sortOrder,
    status: r.status as MenuStatus,
    available: r.available,
    variants,
    groupIds,
  };
}

export function modifierView(r: typeof modifiers.$inferSelect): ModifierView {
  return {
    id: r.id,
    name: r.name,
    priceDeltaPaise: r.priceDeltaPaise,
    available: r.available,
    sortOrder: r.sortOrder,
  };
}

export function groupView(
  r: typeof modifierGroups.$inferSelect,
  mods: ModifierView[],
  itemCount: number,
): GroupView {
  return {
    id: r.id,
    name: r.name,
    minSelect: r.minSelect,
    maxSelect: r.maxSelect,
    sortOrder: r.sortOrder,
    modifiers: mods,
    itemCount,
  };
}
