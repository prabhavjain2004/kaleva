import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { assertOwnMedia } from "@/modules/media";
import { listStationKeys } from "@/modules/stations";
import { listTaxRateNames } from "@/modules/taxes";
import { diff, logChange } from "./changelog";
import { requireCatalogue } from "./guard";
import {
  createItemSchema,
  parseInput,
  updateItemSchema,
  type CreateItemInput,
  type UpdateItemInput,
  type VariantInput,
} from "./input";
import { assertSameSet, maxOrder, ORDER_STEP } from "./order";
import { withNoTax } from "./tax-names";
import {
  itemModifierGroups,
  itemVariants,
  menuCategories,
  menuItems,
  type MenuStatus,
} from "./schema";
import { mutateCatalogue } from "./scoped";
import { itemView, variantView, type ItemView } from "./views";

/**
 * Items and their variants (Tech_3.1.1, Tech_3.1.2). Price always lives on a variant; an item with no
 * real choice has one default variant. Publishing needs every size priced above zero.
 */

async function loadItemView(tx: Tx, itemId: string): Promise<ItemView> {
  const [row] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
  if (!row) throw AppError.notFound("We could not find that dish.");
  const variants = await tx
    .select()
    .from(itemVariants)
    .where(eq(itemVariants.itemId, itemId))
    .orderBy(asc(itemVariants.sortOrder));
  const groups = await tx
    .select({ groupId: itemModifierGroups.groupId })
    .from(itemModifierGroups)
    .where(eq(itemModifierGroups.itemId, itemId))
    .orderBy(asc(itemModifierGroups.sortOrder));
  return itemView(
    row,
    variants.map(variantView),
    groups.map((g) => g.groupId),
  );
}

async function assertCategory(tx: Tx, categoryId: string): Promise<void> {
  requireUuid(categoryId, "category");
  const [row] = await tx
    .select({ id: menuCategories.id })
    .from(menuCategories)
    .where(eq(menuCategories.id, categoryId))
    .limit(1);
  if (!row) throw AppError.validation("Choose a category.", { categoryId: ["Choose a category."] });
}

async function assertTaxAndStation(
  tx: Tx,
  fields: { taxRateName?: string; stationKey?: string },
): Promise<void> {
  if (fields.taxRateName !== undefined) {
    const names = withNoTax(await listTaxRateNames(tx));
    if (!names.includes(fields.taxRateName)) {
      throw AppError.validation("Choose one of your tax rates.", {
        taxRateName: ["Choose one of your tax rates."],
      });
    }
  }
  if (fields.stationKey !== undefined) {
    const keys = await listStationKeys(tx);
    if (!keys.includes(fields.stationKey)) {
      throw AppError.validation("Choose one of your kitchen counters.", {
        stationKey: ["Choose one of your kitchen counters."],
      });
    }
  }
}

/**
 * Makes the item's sizes match `inputs`: sizes with an id are updated, sizes without one are added, and
 * sizes left out are removed. The first size is the default. Returns the prices before and after.
 */
export async function replaceVariants(
  tx: Tx,
  organizationId: string,
  itemId: string,
  inputs: readonly VariantInput[],
): Promise<{ before: Record<string, number>; after: Record<string, number> }> {
  const existing = await tx.select().from(itemVariants).where(eq(itemVariants.itemId, itemId));
  const byId = new Map(existing.map((v) => [v.id, v]));
  for (const input of inputs) {
    if (input.id !== undefined && !byId.has(requireUuid(input.id, "size"))) {
      throw AppError.notFound("We could not find that size.");
    }
  }
  const keep = new Set(inputs.flatMap((i) => (i.id ? [i.id] : [])));
  const removed = existing.filter((v) => !keep.has(v.id)).map((v) => v.id);
  if (removed.length > 0) {
    await tx.delete(itemVariants).where(inArray(itemVariants.id, removed));
  }
  await tx.update(itemVariants).set({ isDefault: false }).where(eq(itemVariants.itemId, itemId));
  for (const [index, input] of inputs.entries()) {
    const values = {
      name: input.name,
      pricePaise: input.pricePaise,
      available: input.available,
      // Back on sale means the sold-out time no longer applies; sold out keeps the time it already has.
      ...(input.available ? { soldOutAt: null } : {}),
      sortOrder: index * ORDER_STEP,
      isDefault: index === 0,
    };
    if (input.id) {
      await tx.update(itemVariants).set(values).where(eq(itemVariants.id, input.id));
    } else {
      await tx.insert(itemVariants).values({ ...values, organizationId, itemId });
    }
  }
  const before: Record<string, number> = {};
  for (const v of existing) before[v.name] = v.pricePaise;
  const after: Record<string, number> = {};
  for (const v of inputs) after[v.name] = v.pricePaise;
  return { before, after };
}

async function nextItemOrder(tx: Tx, categoryId: string): Promise<number> {
  const [last] = await tx
    .select({ n: maxOrder(menuItems.sortOrder) })
    .from(menuItems)
    .where(eq(menuItems.categoryId, categoryId));
  return (last?.n ?? -ORDER_STEP) + ORDER_STEP;
}

export const createItem = defineService(
  "menu.createItem",
  async (ctx: TenantContext, raw: CreateItemInput): Promise<ItemView> => {
    requireCatalogue(ctx, "menu.manage");
    const input = parseInput(createItemSchema, raw);
    return mutateCatalogue(ctx, async (tx) => {
      await assertCategory(tx, input.categoryId);
      await assertTaxAndStation(tx, input);
      await assertOwnMedia(tx, input.imageAssetId);
      const { variants, ...fields } = input;
      const [row] = await tx
        .insert(menuItems)
        .values({
          ...fields,
          organizationId: ctx.orgId,
          sortOrder: await nextItemOrder(tx, input.categoryId),
        })
        .returning();
      if (!row) throw new Error("Item insert returned no row");
      await replaceVariants(tx, ctx.orgId, row.id, variants);
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: row.id,
        entityName: row.name,
        action: "created",
        after: { name: row.name, categoryId: row.categoryId },
      });
      return loadItemView(tx, row.id);
    });
  },
);

export const updateItem = defineService(
  "menu.updateItem",
  async (ctx: TenantContext, itemId: string, raw: UpdateItemInput): Promise<ItemView> => {
    requireCatalogue(ctx, "menu.manage");
    const input = parseInput(updateItemSchema, raw);
    return mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      const [before] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!before) throw AppError.notFound("We could not find that dish.");
      const { variants, ...fields } = input;
      if (fields.categoryId !== undefined) await assertCategory(tx, fields.categoryId);
      await assertTaxAndStation(tx, fields);
      await assertOwnMedia(tx, fields.imageAssetId);
      if (Object.keys(fields).length > 0) {
        await tx.update(menuItems).set(fields).where(eq(menuItems.id, itemId));
      }
      let prices: { before: Record<string, number>; after: Record<string, number> } | null = null;
      if (variants) {
        prices = await replaceVariants(tx, ctx.orgId, itemId, variants);
        if (before.status === "published" && variants.some((v) => v.pricePaise <= 0)) {
          throw AppError.validation("Add a price before this dish can be published.", {
            variants: ["Add a price before this dish can be published."],
          });
        }
      }
      const changed = diff(
        {
          categoryId: before.categoryId,
          name: before.name,
          description: before.description,
          dietaryMark: before.dietaryMark,
          spiceLevel: before.spiceLevel,
          allergens: before.allergens,
          prepMinutes: before.prepMinutes,
          taxRateName: before.taxRateName,
          stationKey: before.stationKey,
          imageAssetId: before.imageAssetId,
        },
        fields,
      );
      const priceChanged =
        prices !== null && JSON.stringify(prices.before) !== JSON.stringify(prices.after);
      if (changed || priceChanged) {
        await logChange(tx, ctx, {
          entityType: "item",
          entityId: itemId,
          entityName: fields.name ?? before.name,
          action: "updated",
          before: { ...changed?.before, ...(priceChanged ? { prices: prices?.before } : {}) },
          after: { ...changed?.after, ...(priceChanged ? { prices: prices?.after } : {}) },
        });
      }
      if (priceChanged && before.status === "published") {
        await audit(tx, {
          organizationId: ctx.orgId,
          actor: { type: "staff", id: ctx.userId },
          action: "menu.price_changed",
          entity: { type: "menu_item", id: itemId },
          before: { prices: prices?.before },
          after: { prices: prices?.after },
          requestId: ctx.requestId ?? null,
        });
      }
      return loadItemView(tx, itemId);
    });
  },
);

/** Publishing makes the dish visible to guests (once its category is published too). Needs every size priced. */
export const setItemStatus = defineService(
  "menu.setItemStatus",
  async (ctx: TenantContext, itemId: string, status: MenuStatus): Promise<ItemView> => {
    requireCatalogue(ctx, "menu.publish");
    if (status !== "draft" && status !== "published") {
      throw AppError.validation("Choose published or hidden.");
    }
    return mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      const [before] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!before) throw AppError.notFound("We could not find that dish.");
      if (before.status === status) return loadItemView(tx, itemId);
      if (status === "published") {
        const variants = await tx
          .select()
          .from(itemVariants)
          .where(eq(itemVariants.itemId, itemId));
        if (variants.length === 0 || variants.some((v) => v.pricePaise <= 0)) {
          throw AppError.validation("Add a price before this dish can be published.", {
            variants: ["Add a price before this dish can be published."],
          });
        }
      }
      await tx.update(menuItems).set({ status }).where(eq(menuItems.id, itemId));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: status === "published" ? "menu.published" : "menu.unpublished",
        entity: { type: "menu_item", id: itemId },
        before: { status: before.status },
        after: { status, name: before.name },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: before.name,
        action: status === "published" ? "published" : "unpublished",
        before: { status: before.status },
        after: { status },
      });
      return loadItemView(tx, itemId);
    });
  },
);

export const deleteItem = defineService(
  "menu.deleteItem",
  async (ctx: TenantContext, itemId: string): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      const [row] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!row) throw AppError.notFound("We could not find that dish.");
      await tx.delete(menuItems).where(eq(menuItems.id, itemId));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "menu.deleted",
        entity: { type: "menu_item", id: itemId },
        before: { name: row.name, status: row.status },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: row.name,
        action: "deleted",
        before: { name: row.name },
      });
    });
  },
);

/** Copies a dish with its sizes and extras into the same category, as a draft. */
export const duplicateItem = defineService(
  "menu.duplicateItem",
  async (ctx: TenantContext, itemId: string): Promise<ItemView> => {
    requireCatalogue(ctx, "menu.manage");
    return mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      const [src] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!src) throw AppError.notFound("We could not find that dish.");
      const copyName = `${src.name} (copy)`.slice(0, 120);
      const [copy] = await tx
        .insert(menuItems)
        .values({
          organizationId: ctx.orgId,
          categoryId: src.categoryId,
          name: copyName,
          description: src.description,
          dietaryMark: src.dietaryMark,
          spiceLevel: src.spiceLevel,
          allergens: src.allergens,
          prepMinutes: src.prepMinutes,
          taxRateName: src.taxRateName,
          stationKey: src.stationKey,
          imageAssetId: src.imageAssetId,
          sortOrder: await nextItemOrder(tx, src.categoryId),
          status: "draft",
          available: src.available,
        })
        .returning();
      if (!copy) throw new Error("Item insert returned no row");
      const variants = await tx
        .select()
        .from(itemVariants)
        .where(eq(itemVariants.itemId, itemId))
        .orderBy(asc(itemVariants.sortOrder));
      for (const v of variants) {
        await tx.insert(itemVariants).values({
          organizationId: ctx.orgId,
          itemId: copy.id,
          name: v.name,
          pricePaise: v.pricePaise,
          isDefault: v.isDefault,
          available: v.available,
          sortOrder: v.sortOrder,
        });
      }
      const links = await tx
        .select()
        .from(itemModifierGroups)
        .where(eq(itemModifierGroups.itemId, itemId));
      for (const l of links) {
        await tx.insert(itemModifierGroups).values({
          organizationId: ctx.orgId,
          itemId: copy.id,
          groupId: l.groupId,
          sortOrder: l.sortOrder,
        });
      }
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: copy.id,
        entityName: copy.name,
        action: "duplicated",
        after: { from: src.name },
      });
      return loadItemView(tx, copy.id);
    });
  },
);

/** Moves dishes to another category (UX_3.1.4 bulk "Move to category"). */
export const moveItems = defineService(
  "menu.moveItems",
  async (ctx: TenantContext, itemIds: string[], categoryId: string): Promise<number> => {
    requireCatalogue(ctx, "menu.manage");
    if (itemIds.length === 0 || itemIds.length > 200) {
      throw AppError.validation("Choose between 1 and 200 dishes.");
    }
    return mutateCatalogue(ctx, async (tx) => {
      await assertCategory(tx, categoryId);
      itemIds.forEach((i) => requireUuid(i, "dish"));
      const rows = await tx.select().from(menuItems).where(inArray(menuItems.id, itemIds));
      if (rows.length !== new Set(itemIds).size)
        throw AppError.notFound("We could not find one of those dishes.");
      let order = await nextItemOrder(tx, categoryId);
      for (const row of rows) {
        await tx
          .update(menuItems)
          .set({ categoryId, sortOrder: order })
          .where(eq(menuItems.id, row.id));
        order += ORDER_STEP;
      }
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: null,
        entityName: `${rows.length} dishes`,
        action: "moved",
        after: { categoryId, names: rows.map((r) => r.name).slice(0, 20) },
      });
      return rows.length;
    });
  },
);

export const reorderItems = defineService(
  "menu.reorderItems",
  async (ctx: TenantContext, categoryId: string, orderedIds: string[]): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(categoryId, "category");
      orderedIds.forEach((i) => requireUuid(i, "dish"));
      const existing = await tx
        .select({ id: menuItems.id })
        .from(menuItems)
        .where(eq(menuItems.categoryId, categoryId))
        .orderBy(asc(menuItems.sortOrder));
      assertSameSet(
        orderedIds,
        existing.map((r) => r.id),
        "dish",
      );
      for (const [index, id] of orderedIds.entries()) {
        await tx
          .update(menuItems)
          .set({ sortOrder: index * ORDER_STEP })
          .where(and(eq(menuItems.id, id), eq(menuItems.categoryId, categoryId)));
      }
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: null,
        entityName: "Dishes",
        action: "reordered",
        after: { categoryId },
      });
    });
  },
);
