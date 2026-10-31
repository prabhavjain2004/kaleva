import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { menuItems } from "@/modules/menu/schema";
import { requireEntitlement } from "@/modules/subscriptions";
import { assertBranchVisible } from "@/modules/tenancy";
import {
  backOfficeSettings,
  ingredients,
  recipes,
  stockLocations,
  stockMovements,
  STOCK_UNITS,
  type MovementReason,
  type StockUnit,
} from "./schema";
import { milliToDecimal, parseMilli, toMilli, weightedAverageCost } from "./units";

/**
 * Inventory services (Tech_9.1, PRD_9.1). Inventory never blocks taking orders (PRD_9.1.2): stock used by
 * an order is recorded even if it takes the balance below zero. Manual write-offs and transfers
 * respect the restaurant's negative-stock setting. Every change is a new ledger row.
 */
const MODULE = "inventory";

export type IngredientView = {
  id: string;
  name: string;
  unit: StockUnit;
  active: boolean;
  minStock: number;
  costPaisePerUnit: number;
  onHandMilli: number;
  valuePaise: number;
  low: boolean;
  negative: boolean;
};

async function needView(ctx: TenantContext, branchId: string): Promise<void> {
  if (!can(ctx, "inventory.view", { branchId })) {
    throw AppError.forbidden("You do not have permission to see stock.");
  }
  await requireEntitlement(ctx, MODULE, branchId);
}

async function needManage(ctx: TenantContext, branchId: string): Promise<void> {
  if (!can(ctx, "inventory.manage", { branchId })) {
    throw AppError.forbidden("You do not have permission to change stock.");
  }
  await requireEntitlement(ctx, MODULE, branchId);
}

/** The outlet's default store, made on first use. */
export async function defaultLocation(tx: Tx, organizationId: string, branchId: string): Promise<string> {
  const find = () =>
    tx
      .select({ id: stockLocations.id })
      .from(stockLocations)
      .where(and(eq(stockLocations.branchId, branchId), eq(stockLocations.isDefault, true)))
      .limit(1);
  const [existing] = await find();
  if (existing) return existing.id;
  await tx
    .insert(stockLocations)
    .values({ organizationId, branchId, name: "Main store", isDefault: true })
    .onConflictDoNothing();
  const [created] = await find();
  if (!created) throw new Error("Could not create the default stock location");
  return created.id;
}

/** On-hand quantity (thousandths) of one ingredient at one outlet, or across the restaurant when no outlet is given. */
export async function onHandMilli(tx: Tx, ingredientId: string, branchId?: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${stockMovements.quantityChange}), 0)` })
    .from(stockMovements)
    .where(
      branchId
        ? and(eq(stockMovements.ingredientId, ingredientId), eq(stockMovements.branchId, branchId))
        : eq(stockMovements.ingredientId, ingredientId),
    );
  return parseMilli(row?.total);
}

async function getSettings(tx: Tx, organizationId: string) {
  const [row] = await tx
    .select()
    .from(backOfficeSettings)
    .where(eq(backOfficeSettings.organizationId, organizationId))
    .limit(1);
  return {
    allowNegativeStock: row?.allowNegativeStock ?? false,
    purchaseApprovalAbovePaise: row?.purchaseApprovalAbovePaise ?? null,
    expenseApprovalAbovePaise: row?.expenseApprovalAbovePaise ?? null,
  };
}
export { getSettings as readBackOfficeSettings };

type MovementInput = {
  organizationId: string;
  branchId: string;
  ingredientId: string;
  quantityMilli: number;
  reason: MovementReason;
  referenceType?: string;
  referenceId?: string;
  unitCostPaise?: number | null;
  note?: string | null;
  createdById?: string | null;
};

/** Writes one ledger row. Zero changes are skipped. Returns false when the same order movement already exists. */
export async function addMovement(tx: Tx, input: MovementInput): Promise<boolean> {
  if (input.quantityMilli === 0) return false;
  const locationId = await defaultLocation(tx, input.organizationId, input.branchId);
  const rows = await tx
    .insert(stockMovements)
    .values({
      organizationId: input.organizationId,
      branchId: input.branchId,
      ingredientId: input.ingredientId,
      locationId,
      quantityChange: milliToDecimal(input.quantityMilli),
      reason: input.reason,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      unitCostPaise: input.unitCostPaise ?? null,
      note: input.note ?? null,
      createdById: input.createdById ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: stockMovements.id });
  return rows.length > 0;
}

/** Brings an ingredient's average cost up to date for goods that just arrived. Call before writing the receipt row. */
export async function applyReceiptCost(
  tx: Tx,
  ingredientId: string,
  receivedMilli: number,
  unitCostPaise: number,
): Promise<void> {
  const [ing] = await tx
    .select({ cost: ingredients.costPaisePerUnit })
    .from(ingredients)
    .where(eq(ingredients.id, ingredientId))
    .for("update");
  if (!ing) throw AppError.notFound("Stock item not found.");
  const total = await onHandMilli(tx, ingredientId);
  const next = weightedAverageCost(total, ing.cost, receivedMilli, unitCostPaise);
  await tx
    .update(ingredients)
    .set({ costPaisePerUnit: next, updatedAt: new Date() })
    .where(eq(ingredients.id, ingredientId));
}

const nameSchema = (v: string) => v.trim();

function requireName(raw: string): string {
  const name = nameSchema(raw);
  if (name.length < 2 || name.length > 80) {
    throw AppError.validation("Enter a name of 2 to 80 characters.", { name: ["Enter a name of 2 to 80 characters."] });
  }
  return name;
}

function requireUnit(unit: string): StockUnit {
  if (!(STOCK_UNITS as readonly string[]).includes(unit)) {
    throw AppError.validation("Choose a unit from the list.", { unit: ["Choose a unit from the list."] });
  }
  return unit as StockUnit;
}

function positiveMilli(value: number, field: string): number {
  const milli = toMilli(value);
  if (!Number.isFinite(value) || milli <= 0) {
    throw AppError.validation("Enter a quantity greater than zero.", { [field]: ["Enter a quantity greater than zero."] });
  }
  return milli;
}

/* ---------- Reading ---------- */

export const listIngredients = defineService(
  "inventory.listIngredients",
  async (ctx: TenantContext, branchId: string): Promise<IngredientView[]> => {
    await needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const list = await tx.select().from(ingredients).orderBy(asc(ingredients.name));
      const balances = await tx
        .select({
          ingredientId: stockMovements.ingredientId,
          total: sql<string>`sum(${stockMovements.quantityChange})`,
        })
        .from(stockMovements)
        .where(eq(stockMovements.branchId, branchId))
        .groupBy(stockMovements.ingredientId);
      const byId = new Map(balances.map((b) => [b.ingredientId, parseMilli(b.total)]));
      return list.map((i) => {
        const onHand = byId.get(i.id) ?? 0;
        const minStock = parseMilli(i.minStockThreshold);
        return {
          id: i.id,
          name: i.name,
          unit: i.unit as StockUnit,
          active: i.active,
          minStock,
          costPaisePerUnit: i.costPaisePerUnit,
          onHandMilli: onHand,
          valuePaise: Math.round((Math.max(onHand, 0) * i.costPaisePerUnit) / 1000),
          low: i.active && minStock > 0 && onHand <= minStock,
          negative: onHand < 0,
        };
      });
    });
  },
);

export type StockValuation = { totalPaise: number; items: { ingredientId: string; name: string; valuePaise: number }[] };

/** Stock valuation at weighted average cost (Tech_9.1.3). Negative balances count as nothing. */
export const getStockValuation = defineService(
  "inventory.getStockValuation",
  async (ctx: TenantContext, branchId: string): Promise<StockValuation> => {
    const list = await listIngredients(ctx, branchId);
    const items = list
      .filter((i) => i.valuePaise > 0)
      .map((i) => ({ ingredientId: i.id, name: i.name, valuePaise: i.valuePaise }));
    return { totalPaise: items.reduce((s, i) => s + i.valuePaise, 0), items };
  },
);

export type MovementView = {
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: StockUnit;
  quantityMilli: number;
  reason: string;
  note: string | null;
  referenceType: string | null;
  createdAt: Date;
};

export const listMovements = defineService(
  "inventory.listMovements",
  async (
    ctx: TenantContext,
    branchId: string,
    options: { ingredientId?: string; limit?: number } = {},
  ): Promise<MovementView[]> => {
    await needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select({ m: stockMovements, name: ingredients.name, unit: ingredients.unit })
        .from(stockMovements)
        .innerJoin(ingredients, eq(ingredients.id, stockMovements.ingredientId))
        .where(
          options.ingredientId
            ? and(eq(stockMovements.branchId, branchId), eq(stockMovements.ingredientId, options.ingredientId))
            : eq(stockMovements.branchId, branchId),
        )
        .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
        .limit(Math.min(options.limit ?? 50, 200));
      return rows.map(({ m, name, unit }) => ({
        id: m.id,
        ingredientId: m.ingredientId,
        ingredientName: name,
        unit: unit as StockUnit,
        quantityMilli: parseMilli(m.quantityChange),
        reason: m.reason,
        note: m.note,
        referenceType: m.referenceType,
        createdAt: m.createdAt,
      }));
    });
  },
);

/* ---------- Changing ---------- */

export type IngredientInput = {
  name: string;
  unit: string;
  minStock?: number;
  /** Stock already on the shelf at this outlet when the item is added. */
  openingQuantity?: number;
  costPaisePerUnit?: number;
};

export const createIngredient = defineService(
  "inventory.createIngredient",
  async (ctx: TenantContext, branchId: string, input: IngredientInput): Promise<{ id: string }> => {
    await needManage(ctx, branchId);
    const name = requireName(input.name);
    const unit = requireUnit(input.unit);
    const minStock = Math.max(0, toMilli(input.minStock ?? 0));
    const cost = Math.max(0, Math.round(input.costPaisePerUnit ?? 0));
    const opening = toMilli(input.openingQuantity ?? 0);
    if (opening < 0) {
      throw AppError.validation("Opening stock cannot be negative.", { openingQuantity: ["Opening stock cannot be negative."] });
    }
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const exists = await tx
        .select({ id: ingredients.id })
        .from(ingredients)
        .where(sql`lower(${ingredients.name}) = lower(${name})`)
        .limit(1);
      if (exists.length > 0) {
        throw AppError.validation("There is already a stock item with that name.", { name: ["There is already a stock item with that name."] });
      }
      const [row] = await tx
        .insert(ingredients)
        .values({
          organizationId: ctx.orgId,
          name,
          unit,
          minStockThreshold: milliToDecimal(minStock),
          costPaisePerUnit: cost,
        })
        .returning({ id: ingredients.id });
      if (!row) throw new Error("Insert returned no row");
      if (opening > 0) {
        await addMovement(tx, {
          organizationId: ctx.orgId,
          branchId,
          ingredientId: row.id,
          quantityMilli: opening,
          reason: "opening",
          referenceType: "manual",
          unitCostPaise: cost,
          note: "Opening stock",
          createdById: ctx.userId,
        });
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "ingredient.created",
        entity: { type: "ingredient", id: row.id },
        after: { name, unit, opening: milliToDecimal(opening) },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id };
    });
  },
);

export const updateIngredient = defineService(
  "inventory.updateIngredient",
  async (
    ctx: TenantContext,
    branchId: string,
    ingredientId: string,
    patch: { name?: string; minStock?: number; active?: boolean },
  ): Promise<void> => {
    await needManage(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [before] = await tx.select().from(ingredients).where(eq(ingredients.id, ingredientId)).limit(1);
      if (!before) throw AppError.notFound("Stock item not found.");
      const set: Partial<typeof ingredients.$inferInsert> = { updatedAt: new Date() };
      if (patch.name !== undefined) set.name = requireName(patch.name);
      if (patch.minStock !== undefined) set.minStockThreshold = milliToDecimal(Math.max(0, toMilli(patch.minStock)));
      if (patch.active !== undefined) set.active = patch.active;
      try {
        await tx.update(ingredients).set(set).where(eq(ingredients.id, ingredientId));
      } catch {
        throw AppError.validation("There is already a stock item with that name.", { name: ["There is already a stock item with that name."] });
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "ingredient.updated",
        entity: { type: "ingredient", id: ingredientId },
        before: { name: before.name, active: before.active, minStock: before.minStockThreshold },
        after: patch,
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const receiveStock = defineService(
  "inventory.receiveStock",
  async (
    ctx: TenantContext,
    branchId: string,
    input: { ingredientId: string; quantity: number; unitCostPaise: number; note?: string },
  ): Promise<void> => {
    await needManage(ctx, branchId);
    const milli = positiveMilli(input.quantity, "quantity");
    const cost = Math.round(input.unitCostPaise);
    if (!Number.isFinite(cost) || cost < 0) {
      throw AppError.validation("Enter the cost of one unit.", { unitCostPaise: ["Enter the cost of one unit."] });
    }
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      await applyReceiptCost(tx, input.ingredientId, milli, cost);
      await addMovement(tx, {
        organizationId: ctx.orgId,
        branchId,
        ingredientId: input.ingredientId,
        quantityMilli: milli,
        reason: "purchase_receipt",
        referenceType: "manual",
        unitCostPaise: cost,
        note: input.note?.trim() || null,
        createdById: ctx.userId,
      });
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "stock.received",
        entity: { type: "ingredient", id: input.ingredientId },
        after: { quantity: milliToDecimal(milli), unitCostPaise: cost },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

function requireReason(reason: string | undefined): string {
  const text = reason?.trim() ?? "";
  if (text.length < 3) {
    throw AppError.validation("Say why, in a few words.", { reason: ["Say why, in a few words."] });
  }
  return text.slice(0, 200);
}

/** A count: sets the balance to what was counted by writing the difference. */
export const adjustStock = defineService(
  "inventory.adjustStock",
  async (
    ctx: TenantContext,
    branchId: string,
    input: { ingredientId: string; countedQuantity: number; reason: string },
  ): Promise<{ changeMilli: number }> => {
    await needManage(ctx, branchId);
    const reason = requireReason(input.reason);
    const counted = toMilli(input.countedQuantity);
    if (!Number.isFinite(input.countedQuantity) || counted < 0) {
      throw AppError.validation("Enter the quantity you counted.", { countedQuantity: ["Enter the quantity you counted."] });
    }
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [ing] = await tx.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.id, input.ingredientId)).for("update");
      if (!ing) throw AppError.notFound("Stock item not found.");
      const current = await onHandMilli(tx, input.ingredientId, branchId);
      const delta = counted - current;
      if (delta === 0) throw AppError.rule("The count matches what the system already has.");
      await addMovement(tx, {
        organizationId: ctx.orgId,
        branchId,
        ingredientId: input.ingredientId,
        quantityMilli: delta,
        reason: "adjustment",
        referenceType: "manual",
        note: reason,
        createdById: ctx.userId,
      });
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "stock.adjusted",
        entity: { type: "ingredient", id: input.ingredientId },
        before: { onHand: milliToDecimal(current) },
        after: { onHand: milliToDecimal(counted) },
        reason,
        requestId: ctx.requestId ?? null,
      });
      return { changeMilli: delta };
    });
  },
);

async function assertCanRemove(tx: Tx, organizationId: string, branchId: string, ingredientId: string, milli: number) {
  const settings = await getSettings(tx, organizationId);
  if (settings.allowNegativeStock) return;
  const current = await onHandMilli(tx, ingredientId, branchId);
  if (current - milli < 0) {
    throw AppError.rule("That is more than is in stock. Count the stock first, or allow negative stock in settings.");
  }
}

export const wasteStock = defineService(
  "inventory.wasteStock",
  async (
    ctx: TenantContext,
    branchId: string,
    input: { ingredientId: string; quantity: number; reason: string },
  ): Promise<void> => {
    await needManage(ctx, branchId);
    const milli = positiveMilli(input.quantity, "quantity");
    const reason = requireReason(input.reason);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [ing] = await tx.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.id, input.ingredientId)).for("update");
      if (!ing) throw AppError.notFound("Stock item not found.");
      await assertCanRemove(tx, ctx.orgId, branchId, input.ingredientId, milli);
      await addMovement(tx, {
        organizationId: ctx.orgId,
        branchId,
        ingredientId: input.ingredientId,
        quantityMilli: -milli,
        reason: "waste",
        referenceType: "manual",
        note: reason,
        createdById: ctx.userId,
      });
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "stock.wasted",
        entity: { type: "ingredient", id: input.ingredientId },
        after: { quantity: milliToDecimal(milli) },
        reason,
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/** Moves stock between two outlets the person can reach (PRD_9.1.1). Both rows share one reference. */
export const transferStock = defineService(
  "inventory.transferStock",
  async (
    ctx: TenantContext,
    input: { fromBranchId: string; toBranchId: string; ingredientId: string; quantity: number; note?: string },
  ): Promise<void> => {
    if (input.fromBranchId === input.toBranchId) {
      throw AppError.validation("Choose two different outlets.", { toBranchId: ["Choose two different outlets."] });
    }
    await needManage(ctx, input.fromBranchId);
    await needManage(ctx, input.toBranchId);
    const milli = positiveMilli(input.quantity, "quantity");
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, input.fromBranchId);
      await assertBranchVisible(tx, input.toBranchId);
      const [ing] = await tx.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.id, input.ingredientId)).for("update");
      if (!ing) throw AppError.notFound("Stock item not found.");
      await assertCanRemove(tx, ctx.orgId, input.fromBranchId, input.ingredientId, milli);
      const reference = randomUUID();
      const base = { organizationId: ctx.orgId, ingredientId: input.ingredientId, referenceType: "transfer", referenceId: reference, note: input.note?.trim() || null, createdById: ctx.userId };
      await addMovement(tx, { ...base, branchId: input.fromBranchId, quantityMilli: -milli, reason: "transfer_out" });
      await addMovement(tx, { ...base, branchId: input.toBranchId, quantityMilli: milli, reason: "transfer_in" });
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: input.fromBranchId,
        actor: { type: "staff", id: ctx.userId },
        action: "stock.transferred",
        entity: { type: "ingredient", id: input.ingredientId },
        after: { toBranchId: input.toBranchId, quantity: milliToDecimal(milli), reference },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/* ---------- Recipes (Tech_9.1.1) ---------- */

export type RecipeLineInput = { ingredientId: string; quantity: number; variantId?: string | null; modifierId?: string | null };
export type RecipeLineView = RecipeLineInput & { id: string; ingredientName: string; unit: StockUnit; quantityMilli: number };

export const getRecipe = defineService(
  "inventory.getRecipe",
  async (ctx: TenantContext, menuItemId: string): Promise<RecipeLineView[]> => {
    if (!can(ctx, "inventory.view")) throw AppError.forbidden("You do not have permission to see stock.");
    await requireEntitlement(ctx, MODULE);
    return forTenant(ctx, async (tx) => {
      const rows = await tx
        .select({ r: recipes, name: ingredients.name, unit: ingredients.unit })
        .from(recipes)
        .innerJoin(ingredients, eq(ingredients.id, recipes.ingredientId))
        .where(eq(recipes.menuItemId, menuItemId))
        .orderBy(asc(recipes.createdAt));
      return rows.map(({ r, name, unit }) => ({
        id: r.id,
        ingredientId: r.ingredientId,
        ingredientName: name,
        unit: unit as StockUnit,
        quantity: parseMilli(r.quantityRequired) / 1000,
        quantityMilli: parseMilli(r.quantityRequired),
        variantId: r.variantId,
        modifierId: r.modifierId,
      }));
    });
  },
);

/** Replaces the dish's recipe with the lines given. An empty list clears it. */
export const saveRecipe = defineService(
  "inventory.saveRecipe",
  async (ctx: TenantContext, menuItemId: string, lines: RecipeLineInput[]): Promise<{ lines: number }> => {
    if (!can(ctx, "inventory.manage")) throw AppError.forbidden("You do not have permission to change stock.");
    await requireEntitlement(ctx, MODULE);
    if (lines.length > 60) throw AppError.validation("A recipe can have at most 60 lines.");
    const seen = new Set<string>();
    for (const l of lines) {
      positiveMilli(l.quantity, "quantity");
      const key = `${l.ingredientId}:${l.variantId ?? ""}:${l.modifierId ?? ""}`;
      if (seen.has(key)) throw AppError.validation("Each ingredient can appear once for the same size and extra.");
      seen.add(key);
    }
    return forTenant(ctx, async (tx) => {
      const [item] = await tx.select({ id: menuItems.id }).from(menuItems).where(eq(menuItems.id, menuItemId)).limit(1);
      if (!item) throw AppError.notFound("Dish not found.");
      if (lines.length > 0) {
        const found = await tx
          .select({ id: ingredients.id })
          .from(ingredients)
          .where(inArray(ingredients.id, [...new Set(lines.map((l) => l.ingredientId))]));
        if (found.length !== new Set(lines.map((l) => l.ingredientId)).size) {
          throw AppError.notFound("One of the stock items was not found.");
        }
      }
      await tx.delete(recipes).where(eq(recipes.menuItemId, menuItemId));
      if (lines.length > 0) {
        await tx.insert(recipes).values(
          lines.map((l) => ({
            organizationId: ctx.orgId,
            menuItemId,
            ingredientId: l.ingredientId,
            variantId: l.variantId ?? null,
            modifierId: l.modifierId ?? null,
            quantityRequired: milliToDecimal(toMilli(l.quantity)),
          })),
        );
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "recipe.saved",
        entity: { type: "menu_item", id: menuItemId },
        after: { lines: lines.length },
        requestId: ctx.requestId ?? null,
      });
      return { lines: lines.length };
    });
  },
);

/* ---------- Settings shared with purchasing and expenses ---------- */

export type BackOfficeSettingsView = {
  allowNegativeStock: boolean;
  purchaseApprovalAbovePaise: number | null;
  expenseApprovalAbovePaise: number | null;
};

export const getBackOfficeSettings = defineService(
  "inventory.getBackOfficeSettings",
  async (ctx: TenantContext): Promise<BackOfficeSettingsView> => {
    if (ctx.kind !== "admin" && !can(ctx, "inventory.view") && !can(ctx, "expenses.view")) {
      throw AppError.forbidden("You do not have permission to see these settings.");
    }
    return forTenant(ctx, (tx) => getSettings(tx, ctx.orgId));
  },
);

export const saveBackOfficeSettings = defineService(
  "inventory.saveBackOfficeSettings",
  async (ctx: TenantContext, input: BackOfficeSettingsView): Promise<void> => {
    if (ctx.kind !== "admin") throw AppError.forbidden("Only an Admin can change these limits.");
    for (const v of [input.purchaseApprovalAbovePaise, input.expenseApprovalAbovePaise]) {
      if (v !== null && (!Number.isInteger(v) || v < 0)) {
        throw AppError.validation("Enter a limit in rupees, or leave it empty.");
      }
    }
    await forTenant(ctx, async (tx) => {
      await tx
        .insert(backOfficeSettings)
        .values({ organizationId: ctx.orgId, ...input })
        .onConflictDoUpdate({
          target: backOfficeSettings.organizationId,
          set: { ...input, updatedAt: new Date() },
        });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "back_office_settings.updated",
        entity: { type: "back_office_settings", id: ctx.orgId },
        after: input,
        requestId: ctx.requestId ?? null,
      });
    });
  },
);
