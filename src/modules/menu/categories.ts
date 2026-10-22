import { asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { logChange } from "./changelog";
import { requireCatalogue } from "./guard";
import { categoryInputSchema, nameField, parseInput } from "./input";
import { assertSameSet, maxOrder, ORDER_STEP } from "./order";
import { menuCategories, menuItems, type MenuStatus } from "./schema";
import { mutateCatalogue } from "./scoped";
import { categoryView, type CategoryView } from "./views";

/**
 * Categories (PRD_3.1.1): one level of subcategories. Removing a category that still holds dishes or
 * subcategories is refused, so nothing is lost by accident.
 */
export const createCategory = defineService(
  "menu.createCategory",
  async (ctx: TenantContext, raw: unknown): Promise<CategoryView> => {
    requireCatalogue(ctx, "menu.manage");
    const input = parseInput(categoryInputSchema, raw);
    return mutateCatalogue(ctx, async (tx) => {
      if (input.parentId) {
        const [parent] = await tx
          .select({ id: menuCategories.id, parentId: menuCategories.parentId })
          .from(menuCategories)
          .where(eq(menuCategories.id, requireUuid(input.parentId, "category")))
          .limit(1);
        if (!parent) throw AppError.notFound("We could not find that category.");
        if (parent.parentId) {
          throw AppError.rule("A category can have one level of subcategories.");
        }
      }
      const [last] = await tx
        .select({ n: maxOrder(menuCategories.sortOrder) })
        .from(menuCategories)
        .where(
          input.parentId
            ? eq(menuCategories.parentId, input.parentId)
            : isNull(menuCategories.parentId),
        );
      const [row] = await tx
        .insert(menuCategories)
        .values({
          organizationId: ctx.orgId,
          parentId: input.parentId,
          name: input.name,
          // A category is visible from the start. What guests see is decided by the dishes in it, which start hidden.
          status: "published",
          sortOrder: (last?.n ?? -ORDER_STEP) + ORDER_STEP,
        })
        .returning();
      if (!row) throw new Error("Category insert returned no row");
      await logChange(tx, ctx, {
        entityType: "category",
        entityId: row.id,
        entityName: row.name,
        action: "created",
        after: { name: row.name, parentId: row.parentId },
      });
      return categoryView(row);
    });
  },
);

export const renameCategory = defineService(
  "menu.renameCategory",
  async (ctx: TenantContext, categoryId: string, name: string): Promise<CategoryView> => {
    requireCatalogue(ctx, "menu.manage");
    const parsed = parseInput(z.object({ name: nameField("the category", 80) }), { name });
    return mutateCatalogue(ctx, async (tx) => {
      requireUuid(categoryId, "category");
      const [before] = await tx
        .select()
        .from(menuCategories)
        .where(eq(menuCategories.id, categoryId))
        .limit(1);
      if (!before) throw AppError.notFound("We could not find that category.");
      const [row] = await tx
        .update(menuCategories)
        .set({ name: parsed.name })
        .where(eq(menuCategories.id, categoryId))
        .returning();
      if (!row) throw AppError.notFound("We could not find that category.");
      await logChange(tx, ctx, {
        entityType: "category",
        entityId: row.id,
        entityName: row.name,
        action: "renamed",
        before: { name: before.name },
        after: { name: row.name },
      });
      return categoryView(row);
    });
  },
);

/** Publishing a category shows it, and the dishes inside it that are themselves published, to guests. */
export const setCategoryStatus = defineService(
  "menu.setCategoryStatus",
  async (ctx: TenantContext, categoryId: string, status: MenuStatus): Promise<CategoryView> => {
    requireCatalogue(ctx, "menu.publish");
    if (status !== "draft" && status !== "published") {
      throw AppError.validation("Choose published or hidden.");
    }
    return mutateCatalogue(ctx, async (tx) => {
      requireUuid(categoryId, "category");
      const [before] = await tx
        .select()
        .from(menuCategories)
        .where(eq(menuCategories.id, categoryId))
        .limit(1);
      if (!before) throw AppError.notFound("We could not find that category.");
      if (before.status === status) return categoryView(before);
      const [row] = await tx
        .update(menuCategories)
        .set({ status })
        .where(eq(menuCategories.id, categoryId))
        .returning();
      if (!row) throw AppError.notFound("We could not find that category.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: status === "published" ? "menu.published" : "menu.unpublished",
        entity: { type: "menu_category", id: row.id },
        before: { status: before.status },
        after: { status: row.status, name: row.name },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "category",
        entityId: row.id,
        entityName: row.name,
        action: status === "published" ? "published" : "unpublished",
        before: { status: before.status },
        after: { status: row.status },
      });
      return categoryView(row);
    });
  },
);

export const deleteCategory = defineService(
  "menu.deleteCategory",
  async (ctx: TenantContext, categoryId: string): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(categoryId, "category");
      const [row] = await tx
        .select()
        .from(menuCategories)
        .where(eq(menuCategories.id, categoryId))
        .limit(1);
      if (!row) throw AppError.notFound("We could not find that category.");
      const [dishes] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(menuItems)
        .where(eq(menuItems.categoryId, categoryId));
      const [children] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(menuCategories)
        .where(eq(menuCategories.parentId, categoryId));
      if ((dishes?.n ?? 0) > 0 || (children?.n ?? 0) > 0) {
        throw AppError.rule(`Move or remove everything in ${row.name} first.`);
      }
      await tx.delete(menuCategories).where(eq(menuCategories.id, categoryId));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "menu.deleted",
        entity: { type: "menu_category", id: row.id },
        before: { name: row.name },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "category",
        entityId: row.id,
        entityName: row.name,
        action: "deleted",
        before: { name: row.name },
      });
    });
  },
);

/** Writes new positions for the siblings under one parent in a single transaction (Tech_3.1.4). */
export const reorderCategories = defineService(
  "menu.reorderCategories",
  async (ctx: TenantContext, parentId: string | null, orderedIds: string[]): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      if (parentId !== null) requireUuid(parentId, "category");
      orderedIds.forEach((id) => requireUuid(id, "category"));
      const existing = await tx
        .select({ id: menuCategories.id })
        .from(menuCategories)
        .where(parentId ? eq(menuCategories.parentId, parentId) : isNull(menuCategories.parentId))
        .orderBy(asc(menuCategories.sortOrder));
      assertSameSet(
        orderedIds,
        existing.map((r) => r.id),
        "category",
      );
      for (const [index, id] of orderedIds.entries()) {
        await tx
          .update(menuCategories)
          .set({ sortOrder: index * ORDER_STEP })
          .where(eq(menuCategories.id, id));
      }
      await logChange(tx, ctx, {
        entityType: "category",
        entityId: parentId,
        entityName: "Categories",
        action: "reordered",
      });
    });
  },
);
