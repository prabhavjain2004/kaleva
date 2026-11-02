import { asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { menuCategories, menuItems } from "@/modules/menu/schema";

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
      const [cats, items] = await Promise.all([
        tx.select().from(menuCategories).orderBy(asc(menuCategories.sortOrder), asc(menuCategories.name)),
        tx.select().from(menuItems).orderBy(asc(menuItems.sortOrder), asc(menuItems.name)),
      ]);
      return [
        ...cats.map((c) => ({
          kind: "category" as const,
          id: c.id,
          name: c.name,
          description: null,
          translatedName: c.translations[TRANSLATION_LOCALE]?.name ?? "",
          translatedDescription: "",
        })),
        ...items.map((i) => ({
          kind: "item" as const,
          id: i.id,
          name: i.name,
          description: i.description,
          translatedName: i.translations[TRANSLATION_LOCALE]?.name ?? "",
          translatedDescription: i.translations[TRANSLATION_LOCALE]?.description ?? "",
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
      const [item] = await tx.select({ translations: menuItems.translations }).from(menuItems).where(eq(menuItems.id, itemId)).for("update").limit(1);
      if (!item) throw AppError.notFound("Dish not found.");
      const { [TRANSLATION_LOCALE]: _removed, ...others } = item.translations;
      const translations = name === "" ? others : { ...others, [TRANSLATION_LOCALE]: { name, description: description || null } };
      await tx.update(menuItems).set({ translations, updatedAt: new Date() }).where(eq(menuItems.id, itemId));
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
      const [cat] = await tx.select({ translations: menuCategories.translations }).from(menuCategories).where(eq(menuCategories.id, categoryId)).for("update").limit(1);
      if (!cat) throw AppError.notFound("Category not found.");
      const { [TRANSLATION_LOCALE]: _removed, ...others } = cat.translations;
      const translations = name === "" ? others : { ...others, [TRANSLATION_LOCALE]: { name } };
      await tx.update(menuCategories).set({ translations, updatedAt: new Date() }).where(eq(menuCategories.id, categoryId));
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
          .select({ id: menuCategories.id, translations: menuCategories.translations })
          .from(menuCategories)
          .where(inArray(menuCategories.id, menu.categories.map((c) => c.id))),
    menu.items.length === 0
      ? []
      : tx
          .select({ id: menuItems.id, translations: menuItems.translations })
          .from(menuItems)
          .where(inArray(menuItems.id, menu.items.map((i) => i.id))),
  ]);
  const cats = new Map(catTr.map((t) => [t.id, t.translations[locale]?.name]));
  const items = new Map(itemTr.map((t) => [t.id, t.translations[locale]]));
  return {
    categories: menu.categories.map((c) => ({ ...c, name: cats.get(c.id) || c.name })),
    items: menu.items.map((i) => {
      const t = items.get(i.id);
      return t?.name ? { ...i, name: t.name, description: t.description ?? i.description } : i;
    }),
  };
}
