import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { menuItems } from "../menu/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * Inventory (Tech_9.1, PRD_9.1, UX_9.1): ingredients, stock locations, an append-only stock
 * movement ledger, recipes, and the back-office settings the stock, purchasing and expense
 * screens share. Quantities are stored in each ingredient's own unit with three decimals.
 */
export const STOCK_UNITS = ["g", "kg", "ml", "l", "pcs"] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];

export const MOVEMENT_REASONS = [
  "opening",
  "purchase_receipt",
  "order_consumed",
  "order_restored",
  "waste",
  "adjustment",
  "transfer_in",
  "transfer_out",
] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];

export const ingredients = pgTable(
  "ingredients",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The unit stock is counted in. Fixed once the ingredient has a movement. */
    unit: text("unit").notNull(),
    /** Low-stock alerts fire when the balance at an outlet falls to this level. */
    minStockThreshold: numeric("min_stock_threshold", { precision: 14, scale: 3 })
      .notNull()
      .default("0"),
    /** Weighted average cost of one unit, updated on each receipt (Tech_9.1.3). */
    costPaisePerUnit: paise("cost_paise_per_unit").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("ingredients_org_name_uq").on(t.organizationId, sql`lower(${t.name})`),
    check("ingredients_unit_chk", sql`${t.unit} in ('g', 'kg', 'ml', 'l', 'pcs')`),
    check("ingredients_cost_chk", sql`${t.costPaisePerUnit} >= 0`),
    check("ingredients_threshold_chk", sql`${t.minStockThreshold} >= 0`),
    ...tenantPolicies("ingredients"),
    ...platformReadPolicies("ingredients"),
  ],
);

export const stockLocations = pgTable(
  "stock_locations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "stock_locations_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("stock_locations_branch_name_uq").on(t.branchId, t.name),
    uniqueIndex("stock_locations_one_default_uq")
      .on(t.branchId)
      .where(sql`${t.isDefault}`),
    ...branchPolicies("stock_locations"),
    ...platformReadPolicies("stock_locations"),
  ],
);

/**
 * The stock ledger. Rows are never changed or deleted (the runtime role cannot): the balance is
 * the sum, and a mistake is fixed with a new row. `reference_*` ties a row to what caused it.
 */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    ingredientId: uuid("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "restrict" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => stockLocations.id, { onDelete: "restrict" }),
    quantityChange: numeric("quantity_change", { precision: 14, scale: 3 }).notNull(),
    reason: text("reason").notNull(),
    /** What the row was caused by: an order, a purchase order, a transfer, or a person's entry. */
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    /** Cost of one unit for receipts, so valuation can be explained. */
    unitCostPaise: paise("unit_cost_paise"),
    note: text("note"),
    createdById: uuid("created_by_id"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "stock_movements_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    index("stock_movements_ingredient_idx").on(t.ingredientId, t.createdAt),
    index("stock_movements_branch_idx").on(t.branchId, t.createdAt),
    // An order uses its ingredients once and gives them back once, however often the event is seen.
    uniqueIndex("stock_movements_order_once_uq")
      .on(t.referenceType, t.referenceId, t.ingredientId, t.reason)
      .where(sql`${t.reason} in ('order_consumed', 'order_restored')`),
    check(
      "stock_movements_reason_chk",
      sql`${t.reason} in ('opening', 'purchase_receipt', 'order_consumed', 'order_restored', 'waste', 'adjustment', 'transfer_in', 'transfer_out')`,
    ),
    check("stock_movements_nonzero_chk", sql`${t.quantityChange} <> 0`),
    ...branchPolicies("stock_movements"),
    ...platformReadPolicies("stock_movements"),
  ],
);

/** What one portion of a dish (or one extras choice) uses (Tech_9.1.1). A recipe line with a modifier adds to the dish. */
export const recipes = pgTable(
  "recipes",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    menuItemId: uuid("menu_item_id").notNull(),
    /** Empty means every size of the dish. */
    variantId: uuid("variant_id"),
    /** Set for an extras choice. Empty means the dish itself. */
    modifierId: uuid("modifier_id"),
    ingredientId: uuid("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    quantityRequired: numeric("quantity_required", { precision: 14, scale: 3 }).notNull(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "recipes_item_org_fk",
      columns: [t.menuItemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    index("recipes_item_idx").on(t.organizationId, t.menuItemId),
    check("recipes_qty_chk", sql`${t.quantityRequired} > 0`),
    ...tenantPolicies("recipes"),
    ...platformReadPolicies("recipes"),
  ],
);

/**
 * Settings shared by stock, purchasing and expenses (one row per restaurant, created when first saved).
 * A missing row means the defaults: no negative stock by hand, no approval limits.
 */
export const backOfficeSettings = pgTable(
  "back_office_settings",
  {
    organizationId: organizationId()
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Manual write-offs and transfers may take stock below zero (Tech_9.1.3). Orders always can. */
    allowNegativeStock: boolean("allow_negative_stock").notNull().default(false),
    /** A purchase order above this needs an Admin to send it. Empty means no limit. */
    purchaseApprovalAbovePaise: paise("purchase_approval_above_paise"),
    /** An expense above this needs someone else to approve it. Empty means no limit. */
    expenseApprovalAbovePaise: paise("expense_approval_above_paise"),
    ...timestamps(),
  },
  () => [...tenantPolicies("back_office_settings"), ...platformReadPolicies("back_office_settings")],
);
