import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { menuCategories, menuItems } from "@/modules/menu/schema";
import { menuCategoryTranslations, menuItemTranslations } from "./schema";

/**
 * Menu translations (Tech_9.7.2, UX_9.7.1). A dish or category can have a name (and for dishes a
 * description) in another language. Guests see it when it exists and the original text otherwise,
 * so a menu is never blank. Orders, tickets and bills always keep the original names: the kitchen
 * reads what the restaurant wrote.
 */
export const TRANSLATION_LOCALE: Exclude<Locale, "en"> = "hi";

export type TranslatableRow = {
  kind: "category" | "item";
  id: string;
  name: string;
  description: string | null;
  translatedName: string;
  translatedDescription: string;
};

export const listTranslatable = defineService(
  "translations.listTranslatable",
  async (ctx: TenantContext): Promise<TranslatableRow[]> => {
    if (!can(ctx, "menu.view")) throw AppError.forbidden("You do not have permission to see the menu.");
    return forTenant(ctx, async (tx) => {
      const [cats, items, catTr, itemTr] = await Promise.all([
        tx.select().from(menuCategories).orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name)),
        tx.select().from(menuItems).orderBy(asc(menuItems.sortOrder), asc(menuItems.name)),
        tx.select().from(menuCategoryTranslations).where(eq(menuCategoryTranslations.locale, TRANSLATION_LOCALE)),
        tx.select().from(menuItemTranslations).where(eq(menuItemTranslations.locale, TRANSLATION_LOCALE)),
      ]);
      const catMap = new Map(catTr.map((t) => [t.categoryId, t]));
      const itemMap = new Map(itemTr.map((t) => [t.itemId, t]));
      return [
        ...cats.map((c) => ({
          kind: "category" as const,
          id: c.id,
          name: c.name,
          description: null,
          translatedName: catMap.get(c.id)?.name ?? "",
          translatedDescription: "",
        })),
        ...items.map((i) => ({
          kind: "item" as const,
          id: i.id,
          name: i.name,
          description: i.description,
          translatedName: itemMap.get(i.id)?.name ?? "",
          translatedDescription: itemMap.get(i.id)?.description ?? "",
        })),
      ];
    });
  },
);

function cleanText(value: string | undefined, max: number): string {
  const text = (value ?? "").trim();
  if (text.length > max) throw AppError.validation(`Keep it under ${max} characters.`);
  if (/[<>]/.test(text)) throw AppError.validation("Please leave out symbols like < and >.");
  return text;
}

/** Saves the translation of a dish. An empty name removes it, and the guest sees the original again. */
export const saveItemTranslation = defineService(
  "translations.saveItemTranslation",
  async (ctx: TenantContext, itemId: string, input: { name: string; description?: string }): Promise<void> => {
    if (!can(ctx, "menu.manage")) throw AppError.forbidden("You do not have permission to change the menu.");
    const name = cleanText(input.name, 120);
    const description = cleanText(input.description, 600);
    await forTenant(ctx, async (tx) => {
      const [item] = await tx.select({ id: menuItems.id }).from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!item) throw AppError.notFound("Dish not found.");
      if (name === "") {
        await tx.delete(menuItemTranslations).where(and(eq(menuItemTranslations.itemId, itemId), eq(menuItemTranslations.locale, TRANSLATION_LOCALE)));
      } else {
        await tx
          .insert(menuItemTranslations)
          .values({ organizationId: ctx.orgId, itemId, locale: TRANSLATION_LOCALE, name, description: description || null })
          .onConflictDoUpdate({
            target: [menuItemTranslations.itemId, menuItemTranslations.locale],
            set: { name, description: description || null, updatedAt: new Date() },
          });
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "language.menu_translated",
        entity: { type: "menu_item", id: itemId },
        after: { locale: TRANSLATION_LOCALE, removed: name === "" },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const saveCategoryTranslation = defineService(
  "translations.saveCategoryTranslation",
  async (ctx: TenantContext, categoryId: string, input: { name: string }): Promise<void> => {
    if (!can(ctx, "menu.manage")) throw AppError.forbidden("You do not have permission to change the menu.");
    const name = cleanText(input.name, 80);
    await forTenant(ctx, async (tx) => {
      const [cat] = await tx.select({ id: menuCategories.id }).from(menuCategories).where(eq(menuCategories.id, categoryId)).limit(1);
      if (!cat) throw AppError.notFound("Category not found.");
      if (name === "") {
        await tx.delete(menuCategoryTranslations).where(and(eq(menuCategoryTranslations.categoryId, categoryId), eq(menuCategoryTranslations.locale, TRANSLATION_LOCALE)));
      } else {
        await tx
          .insert(menuCategoryTranslations)
          .values({ organizationId: ctx.orgId, categoryId, locale: TRANSLATION_LOCALE, name })
          .onConflictDoUpdate({
            target: [menuCategoryTranslations.categoryId, menuCategoryTranslations.locale],
            set: { name, updatedAt: new Date() },
          });
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "language.menu_translated",
        entity: { type: "menu_category", id: categoryId },
        after: { locale: TRANSLATION_LOCALE, removed: name === "" },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/**
 * Overlays translated names and descriptions on a menu a guest is reading, inside a transaction that
 * is already scoped to the restaurant. Anything without a translation keeps its original text.
 */
export async function translateMenu<
  C extends { id: string; name: string },
  I extends { id: string; name: string; description: string | null },
>(tx: Tx, locale: Locale, menu: { categories: C[]; items: I[] }): Promise<{ categories: C[]; items: I[] }> {
  if (locale === DEFAULT_LOCALE) return menu;
  const [catTr, itemTr] = await Promise.all([
    menu.categories.length === 0
      ? []
      : tx
          .select()
          .from(menuCategoryTranslations)
          .where(and(eq(menuCategoryTranslations.locale, locale), inArray(menuCategoryTranslations.categoryId, menu.categories.map((c) => c.id)))),
    menu.items.length === 0
      ? []
      : tx
          .select()
          .from(menuItemTranslations)
          .where(and(eq(menuItemTranslations.locale, locale), inArray(menuItemTranslations.itemId, menu.items.map((i) => i.id)))),
  ]);
  const cats = new Map(catTr.map((t) => [t.categoryId, t.name]));
  const items = new Map(itemTr.map((t) => [t.itemId, t]));
  return {
    categories: menu.categories.map((c) => ({ ...c, name: cats.get(c.id) ?? c.name })),
    items: menu.items.map((i) => {
      const t = items.get(i.id);
      return t ? { ...i, name: t.name, description: t.description ?? i.description } : i;
    }),
  };
}
