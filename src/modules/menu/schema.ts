import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps } from "../../lib/db/columns";
import {
  branchPolicies,
  currentOrg,
  kalevaApp,
  platformReadPolicies,
  tenantPolicies,
} from "../../lib/db/rls";
import { mediaAssets } from "../media/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * The menu catalogue (Tech_3.1.1). It belongs to the organisation; outlet differences are stored
 * separately in `branch_item_overrides` (Tech_3.2.1). Every table carries `organization_id` and is
 * covered by row-level security, and every foreign key between menu tables also names the
 * organisation, so a row can never point at another restaurant's row.
 */

export const MENU_STATUSES = ["draft", "published"] as const;
export type MenuStatus = (typeof MENU_STATUSES)[number];

export const DIETARY_MARKS = ["veg", "non_veg", "egg"] as const;

export const menuCategories = pgTable(
  "menu_categories",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    /** One level of subcategories (Starters > Tandoor). Depth is checked in the service. */
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    status: text("status").notNull().default("draft"),
    ...timestamps(),
  },
  (t) => [
    unique("menu_categories_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "menu_categories_parent_fk",
      columns: [t.parentId, t.organizationId],
      foreignColumns: [t.id, t.organizationId],
    }).onDelete("cascade"),
    index("menu_categories_org_idx").on(t.organizationId, t.parentId, t.sortOrder),
    check("menu_categories_status_chk", sql`${t.status} in ('draft', 'published')`),
    check("menu_categories_name_chk", sql`char_length(btrim(${t.name})) between 1 and 80`),
    ...tenantPolicies("menu_categories"),
    ...platformReadPolicies("menu_categories"),
  ],
);

export const menuItems = pgTable(
  "menu_items",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** Veg, non-veg or egg: shown on every item (Tech_3.1.3, HLD_3.1.4). */
    dietaryMark: text("dietary_mark").notNull(),
    /** 0 = not spicy ... 3 = very spicy. Null means not stated. */
    spiceLevel: smallint("spice_level"),
    allergens: text("allergens"),
    prepMinutes: integer("prep_minutes"),
    /** Names a tax rate of the organisation (`tax_rates.name`). The rate in force is looked up by date. */
    taxRateName: text("tax_rate_name").notNull(),
    /** Points at a kitchen counter key; each outlet maps keys to its own counters (Tech_2.5.1). */
    stationKey: text("station_key").notNull().default("kitchen"),
    /** Photo (`media_assets.id`, added with Tech_3.3.1). */
    imageAssetId: uuid("image_asset_id"),
    sortOrder: integer("sort_order").notNull().default(0),
    status: text("status").notNull().default("draft"),
    /** Restaurant-wide "sold out". Outlets can differ through overrides (Tech_3.2.2). */
    available: boolean("available").notNull().default(true),
    /** When it was switched to sold out, for the optional daily reset (Tech_3.2.2). */
    soldOutAt: timestamp("sold_out_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique("menu_items_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "menu_items_category_fk",
      columns: [t.categoryId, t.organizationId],
      foreignColumns: [menuCategories.id, menuCategories.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "menu_items_image_fk",
      columns: [t.imageAssetId, t.organizationId],
      foreignColumns: [mediaAssets.id, mediaAssets.organizationId],
    }),
    index("menu_items_category_idx").on(t.organizationId, t.categoryId, t.sortOrder),
    check("menu_items_status_chk", sql`${t.status} in ('draft', 'published')`),
    check("menu_items_mark_chk", sql`${t.dietaryMark} in ('veg', 'non_veg', 'egg')`),
    check("menu_items_spice_chk", sql`${t.spiceLevel} is null or ${t.spiceLevel} between 0 and 3`),
    check(
      "menu_items_prep_chk",
      sql`${t.prepMinutes} is null or ${t.prepMinutes} between 0 and 600`,
    ),
    check("menu_items_name_chk", sql`char_length(btrim(${t.name})) between 1 and 120`),
    check("menu_items_station_chk", sql`${t.stationKey} ~ '^[a-z][a-z0-9_]{0,23}$'`),
    ...tenantPolicies("menu_items"),
    ...platformReadPolicies("menu_items"),
  ],
);

/** Price lives on the variant. An item with no real choice has one default variant (Tech_3.1.2). */
export const itemVariants = pgTable(
  "item_variants",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    name: text("name").notNull(),
    pricePaise: paise("price_paise").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    available: boolean("available").notNull().default(true),
    soldOutAt: timestamp("sold_out_at", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique("item_variants_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "item_variants_item_fk",
      columns: [t.itemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    // Exactly one default variant per item.
    uniqueIndex("item_variants_one_default_uq")
      .on(t.itemId)
      .where(sql`${t.isDefault}`),
    index("item_variants_item_idx").on(t.organizationId, t.itemId, t.sortOrder),
    check("item_variants_price_chk", sql`${t.pricePaise} between 0 and 100000000`),
    check("item_variants_name_chk", sql`char_length(btrim(${t.name})) between 1 and 60`),
    ...tenantPolicies("item_variants"),
    ...platformReadPolicies("item_variants"),
  ],
);

/** A group of extras. Groups are reusable: several items can use the same group (Tech_3.1.1). */
export const modifierGroups = pgTable(
  "modifier_groups",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** `minSelect >= 1` means customers must choose. */
    minSelect: integer("min_select").notNull().default(0),
    /** Null means no limit. */
    maxSelect: integer("max_select"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique("modifier_groups_id_org_uq").on(t.id, t.organizationId),
    index("modifier_groups_org_idx").on(t.organizationId, t.sortOrder),
    check("modifier_groups_min_chk", sql`${t.minSelect} between 0 and 50`),
    check(
      "modifier_groups_max_chk",
      sql`${t.maxSelect} is null or (${t.maxSelect} between 1 and 50 and ${t.maxSelect} >= ${t.minSelect})`,
    ),
    check("modifier_groups_name_chk", sql`char_length(btrim(${t.name})) between 1 and 80`),
    ...tenantPolicies("modifier_groups"),
    ...platformReadPolicies("modifier_groups"),
  ],
);

export const modifiers = pgTable(
  "modifiers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").notNull(),
    name: text("name").notNull(),
    /** Extra price in paise; never negative. */
    priceDeltaPaise: paise("price_delta_paise").notNull().default(0),
    available: boolean("available").notNull().default(true),
    soldOutAt: timestamp("sold_out_at", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique("modifiers_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "modifiers_group_fk",
      columns: [t.groupId, t.organizationId],
      foreignColumns: [modifierGroups.id, modifierGroups.organizationId],
    }).onDelete("cascade"),
    index("modifiers_group_idx").on(t.organizationId, t.groupId, t.sortOrder),
    check("modifiers_price_chk", sql`${t.priceDeltaPaise} between 0 and 100000000`),
    check("modifiers_name_chk", sql`char_length(btrim(${t.name})) between 1 and 60`),
    ...tenantPolicies("modifiers"),
    ...platformReadPolicies("modifiers"),
  ],
);

export const itemModifierGroups = pgTable(
  "item_modifier_groups",
  {
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    groupId: uuid("group_id").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    unique("item_modifier_groups_pk").on(t.itemId, t.groupId),
    foreignKey({
      name: "item_modifier_groups_item_fk",
      columns: [t.itemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "item_modifier_groups_group_fk",
      columns: [t.groupId, t.organizationId],
      foreignColumns: [modifierGroups.id, modifierGroups.organizationId],
    }).onDelete("cascade"),
    index("item_modifier_groups_group_idx").on(t.organizationId, t.groupId),
    ...tenantPolicies("item_modifier_groups"),
    ...platformReadPolicies("item_modifier_groups"),
  ],
);

/**
 * A history people can read: who changed what, and when (Tech_3.4.3). Order lines keep their own
 * snapshots, so this table is never needed to rebuild an order (HLD_3.4.2).
 */
export const menuChangeLog = pgTable(
  "menu_change_log",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    /** `category`, `item`, `group` or `import`. */
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    /** Short readable name of the thing, so the history still makes sense after a delete. */
    entityName: text("entity_name").notNull(),
    action: text("action").notNull(),
    /** Only the fields that changed. */
    before: jsonb("before"),
    after: jsonb("after"),
    actorId: uuid("actor_id"),
    /** Set when the change applies to one outlet only (an override or a sold-out switch). */
    branchId: uuid("branch_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("menu_change_log_org_idx").on(t.organizationId, t.occurredAt.desc()),
    index("menu_change_log_entity_idx").on(t.organizationId, t.entityType, t.entityId),
    // Append-only for the runtime role: it may read and add rows, never edit or remove them.
    pgPolicy("menu_change_log_read", {
      for: "select",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("menu_change_log_insert", {
      for: "insert",
      to: kalevaApp,
      withCheck: sql`organization_id = ${currentOrg}`,
    }),
    ...platformReadPolicies("menu_change_log"),
  ],
);

/**
 * Outlet differences (Tech_3.2.1). A value that is set here wins for that outlet; a null value means the
 * restaurant-wide value applies. This is the only inheritance rule (HLD_3.1.1).
 *
 * A row with `variant_id` null overrides the dish itself (visibility and availability). A row with a
 * `variant_id` overrides one size (price and availability).
 */
export const branchItemOverrides = pgTable(
  "branch_item_overrides",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    itemId: uuid("item_id").notNull(),
    variantId: uuid("variant_id"),
    /** Size rows only. Null means use the restaurant price. */
    pricePaise: paise("price_paise"),
    available: boolean("available"),
    /** Dish rows only. True hides the dish at this outlet. */
    hidden: boolean("hidden"),
    soldOutAt: timestamp("sold_out_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "branch_item_overrides_branch_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "branch_item_overrides_item_fk",
      columns: [t.itemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "branch_item_overrides_variant_fk",
      columns: [t.variantId, t.organizationId],
      foreignColumns: [itemVariants.id, itemVariants.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("branch_item_overrides_item_uq")
      .on(t.branchId, t.itemId)
      .where(sql`${t.variantId} is null`),
    uniqueIndex("branch_item_overrides_variant_uq")
      .on(t.branchId, t.variantId)
      .where(sql`${t.variantId} is not null`),
    index("branch_item_overrides_item_idx").on(t.organizationId, t.itemId),
    check(
      "branch_item_overrides_shape_chk",
      sql`(${t.variantId} is not null or ${t.pricePaise} is null) and (${t.variantId} is null or ${t.hidden} is null)`,
    ),
    check(
      "branch_item_overrides_price_chk",
      sql`${t.pricePaise} is null or ${t.pricePaise} between 0 and 100000000`,
    ),
    ...branchPolicies("branch_item_overrides"),
    ...platformReadPolicies("branch_item_overrides"),
  ],
);

/** Sold-out switch for one extra at one outlet. */
export const branchModifierOverrides = pgTable(
  "branch_modifier_overrides",
  {
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    modifierId: uuid("modifier_id").notNull(),
    available: boolean("available").notNull(),
    soldOutAt: timestamp("sold_out_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ name: "branch_modifier_overrides_pk", columns: [t.branchId, t.modifierId] }),
    foreignKey({
      name: "branch_modifier_overrides_branch_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "branch_modifier_overrides_modifier_fk",
      columns: [t.modifierId, t.organizationId],
      foreignColumns: [modifiers.id, modifiers.organizationId],
    }).onDelete("cascade"),
    ...branchPolicies("branch_modifier_overrides"),
    ...platformReadPolicies("branch_modifier_overrides"),
  ],
);

/** Per-outlet menu settings: whether sold-out switches reset at the start of the next business day. */
export const branchMenuSettings = pgTable(
  "branch_menu_settings",
  {
    branchId: uuid("branch_id").primaryKey(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    resetSoldOutDaily: boolean("reset_sold_out_daily").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "branch_menu_settings_branch_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    ...branchPolicies("branch_menu_settings"),
    ...platformReadPolicies("branch_menu_settings"),
  ],
);

/**
 * Time-based menus (Tech_3.2.3). One row is one window on a category or a dish. A category or dish with
 * no rows is always available. Evaluated in the outlet's timezone.
 */
export const menuSchedules = pgTable(
  "menu_schedules",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id"),
    itemId: uuid("item_id"),
    /** ISO weekdays, 1 = Monday ... 7 = Sunday. */
    days: smallint("days").array().notNull(),
    startMinute: integer("start_minute").notNull(),
    endMinute: integer("end_minute").notNull(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "menu_schedules_category_fk",
      columns: [t.categoryId, t.organizationId],
      foreignColumns: [menuCategories.id, menuCategories.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "menu_schedules_item_fk",
      columns: [t.itemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    index("menu_schedules_category_idx").on(t.organizationId, t.categoryId),
    index("menu_schedules_item_idx").on(t.organizationId, t.itemId),
    check(
      "menu_schedules_target_chk",
      sql`(${t.categoryId} is not null)::int + (${t.itemId} is not null)::int = 1`,
    ),
    check(
      "menu_schedules_days_chk",
      sql`cardinality(${t.days}) between 1 and 7 and ${t.days} <@ array[1,2,3,4,5,6,7]::smallint[]`,
    ),
    check(
      "menu_schedules_minutes_chk",
      sql`${t.startMinute} between 0 and 1439 and ${t.endMinute} between 0 and 1439 and ${t.startMinute} <> ${t.endMinute}`,
    ),
    ...tenantPolicies("menu_schedules"),
    ...platformReadPolicies("menu_schedules"),
  ],
);

/**
 * The dishes an owner features on the public page (Tech_3.7.1). A list can belong to the whole restaurant
 * (`branch_id` null) or to one outlet, which then uses its own list. A small fixed maximum keeps the page
 * focused; the service enforces it.
 */
export const featuredItems = pgTable(
  "featured_items",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").notNull(),
    branchId: uuid("branch_id"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "featured_items_item_fk",
      columns: [t.itemId, t.organizationId],
      foreignColumns: [menuItems.id, menuItems.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "featured_items_branch_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("featured_items_org_item_uq")
      .on(t.organizationId, t.itemId)
      .where(sql`${t.branchId} is null`),
    uniqueIndex("featured_items_branch_item_uq")
      .on(t.branchId, t.itemId)
      .where(sql`${t.branchId} is not null`),
    index("featured_items_org_idx").on(t.organizationId, t.branchId, t.sortOrder),
    ...tenantPolicies("featured_items"),
    ...platformReadPolicies("featured_items"),
  ],
);
