import { asc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { isUuid, requireUuid } from "@/lib/id";
import { branchesWith, can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible } from "@/modules/tenancy";
import { logChange } from "./changelog";
import { loadEffectiveMenu, guestVisible, type EffectiveItem } from "./effective";
import { MAX_FEATURED } from "./featured-limit";
import { ORDER_STEP } from "./order";
import { featuredItems, menuItems } from "./schema";
import { mutateCatalogue } from "./scoped";

/**
 * Featured dishes (Tech_3.7, UX_3.7). The owner picks the famous dishes shown first on the public page, up to
 * a small limit. An outlet may have its own list; when it has none it uses the restaurant's list. A dish that
 * is not published, or is hidden, sold out of its schedule or hidden at the outlet, drops out when the page is
 * read, without anyone having to edit the list (Tech_3.7.2).
 */
export { MAX_FEATURED };

export type FeaturedList = {
  /** Null is the restaurant-wide list. */
  branchId: string | null;
  items: { itemId: string; name: string; published: boolean }[];
};

/**
 * The restaurant-wide list needs the permission at every outlet. An outlet's own list needs it at that outlet only, so
 * a manager of one outlet cannot change what the others show.
 */
function requireEdit(ctx: TenantContext, branchId: string | null): void {
  const allowed =
    ctx.kind === "admin" ||
    (branchId === null
      ? branchesWith(ctx, "settings.manage") === "*"
      : can(ctx, "settings.manage", { branchId }));
  if (!allowed) {
    throw AppError.forbidden(
      "You do not have access to the public page. Ask an Admin to update your access level.",
    );
  }
}

async function readList(tx: Tx, branchId: string | null): Promise<FeaturedList> {
  const rows = await tx
    .select({
      itemId: featuredItems.itemId,
      name: menuItems.name,
      status: menuItems.status,
    })
    .from(featuredItems)
    .innerJoin(menuItems, eq(menuItems.id, featuredItems.itemId))
    .where(branchId ? eq(featuredItems.branchId, branchId) : isNull(featuredItems.branchId))
    .orderBy(asc(featuredItems.sortOrder));
  return {
    branchId,
    items: rows.map((r) => ({
      itemId: r.itemId,
      name: r.name,
      published: r.status === "published",
    })),
  };
}

export const getFeatured = defineService(
  "menu.getFeatured",
  async (ctx: TenantContext, branchId: string | null = null): Promise<FeaturedList> => {
    if (ctx.kind !== "admin" && !can(ctx, "settings.view") && !can(ctx, "menu.view")) {
      throw AppError.forbidden(
        "You do not have access to the public page. Ask an Admin to update your access level.",
      );
    }
    return forTenant(ctx, async (tx) => {
      if (branchId !== null) await assertBranchVisible(tx, branchId);
      return readList(tx, branchId);
    });
  },
);

/** Replaces the list with these dishes, in this order. */
export const setFeatured = defineService(
  "menu.setFeatured",
  async (
    ctx: TenantContext,
    branchId: string | null,
    orderedItemIds: string[],
  ): Promise<FeaturedList> => {
    requireEdit(ctx, branchId);
    if (!Array.isArray(orderedItemIds) || orderedItemIds.some((i) => !isUuid(i))) {
      throw AppError.validation("Choose dishes from your menu.");
    }
    if (new Set(orderedItemIds).size !== orderedItemIds.length) {
      throw AppError.validation("Each dish can be chosen once.");
    }
    if (orderedItemIds.length > MAX_FEATURED) {
      throw AppError.validation(`You can feature up to ${MAX_FEATURED} dishes.`);
    }
    return mutateCatalogue(ctx, async (tx) => {
      if (branchId !== null) await assertBranchVisible(tx, requireUuid(branchId, "outlet"));
      if (orderedItemIds.length > 0) {
        const found = await tx
          .select({ id: menuItems.id })
          .from(menuItems)
          .where(inArray(menuItems.id, orderedItemIds));
        if (found.length !== orderedItemIds.length) {
          throw AppError.validation("One of those dishes is not on your menu any more.");
        }
      }
      const before = await readList(tx, branchId);
      await tx
        .delete(featuredItems)
        .where(branchId ? eq(featuredItems.branchId, branchId) : isNull(featuredItems.branchId));
      for (const [index, itemId] of orderedItemIds.entries()) {
        await tx.insert(featuredItems).values({
          organizationId: ctx.orgId,
          itemId,
          branchId,
          sortOrder: index * ORDER_STEP,
        });
      }
      const after = await readList(tx, branchId);
      await logChange(tx, ctx, {
        entityType: "featured",
        entityId: branchId,
        entityName: "Featured dishes",
        action: "featured_changed",
        before: { dishes: before.items.map((i) => i.name) },
        after: { dishes: after.items.map((i) => i.name) },
        branchId,
      });
      return after;
    });
  },
);

/**
 * What the public page shows: the outlet's own list if it has one, otherwise the restaurant's, limited to dishes
 * a guest can see right now. Run inside a scoped read-only transaction (the public reader, Tech_4.3.1).
 */
export async function getFeaturedForGuests(
  tx: Tx,
  branchId: string,
  at: Date = new Date(),
): Promise<EffectiveItem[]> {
  const own = await readList(tx, branchId);
  const list = own.items.length > 0 ? own : await readList(tx, null);
  if (list.items.length === 0) return [];
  const visible = guestVisible(await loadEffectiveMenu(tx, branchId, at));
  const byId = new Map(visible.items.map((i) => [i.id, i]));
  return list.items.flatMap((f) => {
    const item = byId.get(f.itemId);
    return item ? [item] : [];
  });
}
