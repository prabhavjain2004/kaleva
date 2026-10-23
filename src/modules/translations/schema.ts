import { sql } from "drizzle-orm";
import { check, foreignKey, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { menuCategories, menuItems } from "../menu/schema";
import { organizations } from "../tenancy/schema";

/**
 * Menu translations (Tech_9.7.2). Names and descriptions for a language other than the default.
 * A guest sees the translation when there is one and the default text otherwise, so a page is
 * never blank (UX_9.7.1). The default language (English) lives on the dish and category themselves.
 */
export const LOCALES = ["en", "hi"] as const;
export type Locale = (typeof LOCALES)[number];

export const menuItemTranslations = pgTable(
  "menu_item_translations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    locale: text("locale").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "menu_item_translations_item_org_fk",
      columns: [t.itemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("menu_item_translations_uq").on(t.itemId, t.locale),
    check("menu_item_translations_locale_chk", sql`${t.locale} in ('hi')`),
    check("menu_item_translations_name_chk", sql`char_length(btrim(${t.name})) between 1 and 120`),
    ...tenantPolicies("menu_item_translations"),
    ...platformReadPolicies("menu_item_translations"),
  ],
);

export const menuCategoryTranslations = pgTable(
  "menu_category_translations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").notNull(),
    locale: text("locale").notNull(),
    name: text("name").notNull(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "menu_category_translations_cat_org_fk",
      columns: [t.categoryId, t.organizationId],
      foreignColumns: [menuCategories.id, menuCategories.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("menu_category_translations_uq").on(t.categoryId, t.locale),
    check("menu_category_translations_locale_chk", sql`${t.locale} in ('hi')`),
    check("menu_category_translations_name_chk", sql`char_length(btrim(${t.name})) between 1 and 80`),
    ...tenantPolicies("menu_category_translations"),
    ...platformReadPolicies("menu_category_translations"),
  ],
);
