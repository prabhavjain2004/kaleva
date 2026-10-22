import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgPolicy,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { branchPolicies, kalevaPlatform, tenantPolicies } from "../../lib/db/rls";
import { organizations, branches } from "../tenancy/schema";

/**
 * Inventory Module (Tech_9.1, PRD_9.1, UX_9.1).
 * Supports ingredients, stock locations, recipe mappings, and an append-only stock movement ledger.
 */
export const ingredients = pgTable(
  "ingredients",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    unit: text("unit").notNull(), // e.g. "kg", "g", "l", "ml", "pcs"
    minStockThreshold: numeric("min_stock_threshold", { precision: 12, scale: 3 }).default("0"),
    costPaisePerUnit: paise("cost_paise_per_unit").default(0),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("ingredients_org_name_uq").on(t.organizationId, t.name),
    ...tenantPolicies("ingredients"),
    pgPolicy("ingredients_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);

export const stockLocations = pgTable(
  "stock_locations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId().references(() => branches.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("stock_locations_branch_name_uq").on(t.branchId, t.name),
    ...branchPolicies("stock_locations"),
    pgPolicy("stock_locations_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);

/**
 * Append-only stock movement ledger (Tech_9.1.1).
 * Never updated or deleted; audit and valuation derive from the sequence of movements.
 */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId().references(() => branches.id, { onDelete: "cascade" }),
    ingredientId: uuid("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "restrict" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id, { onDelete: "restrict" }),
    quantityChange: numeric("quantity_change", { precision: 12, scale: 3 }).notNull(),
    reason: text("reason").notNull(), // 'purchase_receipt' | 'order_consumed' | 'order_restored' | 'waste' | 'adjustment'
    referenceType: text("reference_type"), // 'order' | 'purchase_order' | 'manual'
    referenceId: text("reference_id"),
    note: text("note"),
    ...timestamps(),
  },
  (t) => [
    index("stock_movements_ingredient_idx").on(t.ingredientId, t.createdAt),
    index("stock_movements_branch_idx").on(t.branchId, t.createdAt),
    ...branchPolicies("stock_movements"),
    pgPolicy("stock_movements_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);

export const recipes = pgTable(
  "recipes",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    menuItemId: uuid("menu_item_id").notNull(),
    variantId: uuid("variant_id"),
    ingredientId: uuid("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    quantityRequired: numeric("quantity_required", { precision: 12, scale: 3 }).notNull(),
    ...timestamps(),
  },
  (t) => [
    index("recipes_item_idx").on(t.organizationId, t.menuItemId),
    ...tenantPolicies("recipes"),
    pgPolicy("recipes_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);
