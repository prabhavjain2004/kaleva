import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { branchesWith, can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { assertBranchVisible, listBranchesInScope } from "@/modules/tenancy";
import { logChange } from "./changelog";
import { requireBranchPermission, requireMenuView } from "./guard";
import { MAX_PRICE_PAISE, parseInput } from "./input";
import {
  branchItemOverrides,
  branchMenuSettings,
  branchModifierOverrides,
  itemVariants,
  menuItems,
  modifiers,
} from "./schema";
import { mutateBranch, mutateCatalogue } from "./scoped";

/**
 * Outlet differences and the sold-out switch (Tech_3.2.1, Tech_3.2.2). A value set for an outlet wins for
 * that outlet; clearing it brings the restaurant value back. Resolution itself happens only in
 * `loadEffectiveMenu`.
 */

export type VariantDifference = {
  variantId: string;
  name: string;
  /** The restaurant-wide price, for showing what the outlet differs from. */
  pricePaise: number;
  overridePricePaise: number | null;
  overrideAvailable: boolean | null;
};

export type OutletDifference = {
  branchId: string;
  branchName: string;
  overrideHidden: boolean | null;
  overrideAvailable: boolean | null;
  variants: VariantDifference[];
};

/** The "Outlets" tab of a dish (UX_3.2.2): one row per outlet the caller can see. */
export const getItemOutletDifferences = defineService(
  "menu.getItemOutletDifferences",
  async (ctx: TenantContext, itemId: string): Promise<OutletDifference[]> => {
    requireMenuView(ctx);
    const reachable = branchesWith(ctx, "menu.view");
    const outlets = await listBranchesInScope({
      orgId: ctx.orgId,
      userId: ctx.userId,
      branchIds: reachable,
    });
    return forTenant(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      const [item] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!item) throw AppError.notFound("We could not find that dish.");
      const variants = await tx
        .select()
        .from(itemVariants)
        .where(eq(itemVariants.itemId, itemId))
        .orderBy(asc(itemVariants.sortOrder));
      const overrides = await tx
        .select()
        .from(branchItemOverrides)
        .where(eq(branchItemOverrides.itemId, itemId));
      return outlets.map((b) => {
        const dish = overrides.find((o) => o.branchId === b.id && o.variantId === null);
        return {
          branchId: b.id,
          branchName: b.name,
          overrideHidden: dish?.hidden ?? null,
          overrideAvailable: dish?.available ?? null,
          variants: variants.map((v) => {
            const o = overrides.find((x) => x.branchId === b.id && x.variantId === v.id);
            return {
              variantId: v.id,
              name: v.name,
              pricePaise: v.pricePaise,
              overridePricePaise: o?.pricePaise ?? null,
              overrideAvailable: o?.available ?? null,
            };
          }),
        };
      });
    });
  },
);

/** Removes an override row when nothing is set on it any more, so "Reset to default" leaves no residue. */
async function dropIfEmpty(tx: Tx, rowId: string): Promise<void> {
  const [row] = await tx
    .select()
    .from(branchItemOverrides)
    .where(eq(branchItemOverrides.id, rowId))
    .limit(1);
  if (row && row.pricePaise === null && row.available === null && row.hidden === null) {
    await tx.delete(branchItemOverrides).where(eq(branchItemOverrides.id, rowId));
  }
}

async function upsertOverride(
  tx: Tx,
  ctx: TenantContext,
  key: { branchId: string; itemId: string; variantId: string | null },
  patch: {
    pricePaise?: number | null;
    available?: boolean | null;
    hidden?: boolean | null;
    soldOutAt?: Date | null;
  },
): Promise<void> {
  const [existing] = await tx
    .select()
    .from(branchItemOverrides)
    .where(
      and(
        eq(branchItemOverrides.branchId, key.branchId),
        eq(branchItemOverrides.itemId, key.itemId),
        key.variantId
          ? eq(branchItemOverrides.variantId, key.variantId)
          : isNull(branchItemOverrides.variantId),
      ),
    )
    .limit(1);
  if (existing) {
    await tx.update(branchItemOverrides).set(patch).where(eq(branchItemOverrides.id, existing.id));
    await dropIfEmpty(tx, existing.id);
  } else {
    const [row] = await tx
      .insert(branchItemOverrides)
      .values({ organizationId: ctx.orgId, ...key, ...patch })
      .returning({ id: branchItemOverrides.id });
    if (row) await dropIfEmpty(tx, row.id);
  }
}

const hiddenSchema = z.object({ hidden: z.boolean().nullable() });
const priceSchema = z.object({
  pricePaise: z
    .number({ error: "Enter a price." })
    .int("Enter a price in rupees and paise.")
    .min(0, "A price cannot be negative.")
    .max(MAX_PRICE_PAISE, "That price is too high.")
    .nullable(),
});

/** Hides a dish at one outlet, or brings it back (null follows the restaurant). */
export const setItemHidden = defineService(
  "menu.setItemHidden",
  async (
    ctx: TenantContext,
    branchId: string,
    itemId: string,
    raw: { hidden: boolean | null },
  ): Promise<void> => {
    requireBranchPermission(ctx, "menu.manage", branchId);
    const input = parseInput(hiddenSchema, raw);
    await mutateBranch(ctx, branchId, async (tx) => {
      await assertBranchVisible(tx, branchId);
      requireUuid(itemId, "dish");
      const [item] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!item) throw AppError.notFound("We could not find that dish.");
      await upsertOverride(
        tx,
        ctx,
        { branchId, itemId, variantId: null },
        { hidden: input.hidden },
      );
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: item.name,
        action: input.hidden ? "hidden_at_outlet" : "shown_at_outlet",
        after: { hidden: input.hidden },
        branchId,
      });
    });
  },
);

/** Sets the price of one size at one outlet. `null` clears it so the restaurant price applies again. */
export const setVariantPrice = defineService(
  "menu.setVariantPrice",
  async (
    ctx: TenantContext,
    branchId: string,
    variantId: string,
    raw: { pricePaise: number | null },
  ): Promise<void> => {
    requireBranchPermission(ctx, "menu.manage", branchId);
    const input = parseInput(priceSchema, raw);
    await mutateBranch(ctx, branchId, async (tx) => {
      await assertBranchVisible(tx, branchId);
      requireUuid(variantId, "size");
      const [variant] = await tx
        .select()
        .from(itemVariants)
        .where(eq(itemVariants.id, variantId))
        .limit(1);
      if (!variant) throw AppError.notFound("We could not find that size.");
      const [item] = await tx
        .select()
        .from(menuItems)
        .where(eq(menuItems.id, variant.itemId))
        .limit(1);
      const [before] = await tx
        .select()
        .from(branchItemOverrides)
        .where(
          and(
            eq(branchItemOverrides.branchId, branchId),
            eq(branchItemOverrides.variantId, variantId),
          ),
        )
        .limit(1);
      await upsertOverride(
        tx,
        ctx,
        { branchId, itemId: variant.itemId, variantId },
        { pricePaise: input.pricePaise },
      );
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "menu.price_changed",
        entity: { type: "item_variant", id: variantId },
        before: { pricePaise: before?.pricePaise ?? null },
        after: { pricePaise: input.pricePaise, item: item?.name, size: variant.name },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: variant.itemId,
        entityName: item?.name ?? "Dish",
        action: "outlet_price",
        before: { pricePaise: before?.pricePaise ?? null },
        after: { size: variant.name, pricePaise: input.pricePaise },
        branchId,
      });
    });
  },
);

/** "Reset to default" for a dish or one of its sizes at an outlet (UX_3.2.2). */
export type ResetWhat = "price" | "hidden" | "availability" | "all";

/**
 * "Reset to default" for a dish or one of its sizes at an outlet (UX_3.2.2). It resets only what it names, so putting a
 * price back never changes whether the dish is sold out there.
 */
export const resetOutletDifference = defineService(
  "menu.resetOutletDifference",
  async (
    ctx: TenantContext,
    branchId: string,
    itemId: string,
    variantId: string | null = null,
    what: ResetWhat = "all",
  ): Promise<void> => {
    requireBranchPermission(ctx, "menu.manage", branchId);
    if (!["price", "hidden", "availability", "all"].includes(what)) {
      throw AppError.validation("Choose what to reset.");
    }
    await mutateBranch(ctx, branchId, async (tx) => {
      await assertBranchVisible(tx, branchId);
      requireUuid(itemId, "dish");
      if (variantId !== null) requireUuid(variantId, "size");
      const [item] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      if (!item) throw AppError.notFound("We could not find that dish.");
      const [row] = await tx
        .select()
        .from(branchItemOverrides)
        .where(
          and(
            eq(branchItemOverrides.branchId, branchId),
            eq(branchItemOverrides.itemId, itemId),
            variantId
              ? eq(branchItemOverrides.variantId, variantId)
              : isNull(branchItemOverrides.variantId),
          ),
        )
        .limit(1);
      if (row) {
        if (what === "all") {
          await tx.delete(branchItemOverrides).where(eq(branchItemOverrides.id, row.id));
        } else {
          await tx
            .update(branchItemOverrides)
            .set(
              what === "price"
                ? { pricePaise: null }
                : what === "hidden"
                  ? { hidden: null }
                  : { available: null, soldOutAt: null },
            )
            .where(eq(branchItemOverrides.id, row.id));
          await dropIfEmpty(tx, row.id);
        }
      }
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: item.name,
        action: "outlet_reset",
        after: { what },
        branchId,
      });
    });
  },
);

/**
 * Takes away every outlet's own availability switch for one dish or size, so a restaurant-wide change really reaches all
 * outlets. Rows that end up holding nothing are removed.
 */
async function clearOutletAvailability(
  tx: Tx,
  target: { itemId: string } | { variantId: string },
): Promise<void> {
  const where =
    "variantId" in target
      ? eq(branchItemOverrides.variantId, target.variantId)
      : and(eq(branchItemOverrides.itemId, target.itemId), isNull(branchItemOverrides.variantId));
  await tx.update(branchItemOverrides).set({ available: null, soldOutAt: null }).where(where);
  await tx
    .delete(branchItemOverrides)
    .where(
      and(
        where,
        isNull(branchItemOverrides.pricePaise),
        isNull(branchItemOverrides.available),
        isNull(branchItemOverrides.hidden),
      ),
    );
}

/* ---------- Sold out (Tech_3.2.2) ---------- */

export type SoldOutTarget =
  | { itemId: string; variantId?: undefined; modifierId?: undefined }
  | { variantId: string; itemId?: undefined; modifierId?: undefined }
  | { modifierId: string; itemId?: undefined; variantId?: undefined };

function requireAvailabilityAt(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "menu.availability", { branchId }) && !can(ctx, "menu.manage", { branchId })) {
    throw AppError.forbidden(
      "You do not have access to mark dishes sold out. Ask an Admin to update your access level.",
    );
  }
}

/**
 * Marks a dish, a size or an extra sold out at one outlet, or available again. Turning it back on follows
 * the restaurant value when that is available, so a later restaurant-wide change still reaches the outlet.
 */
export const setSoldOut = defineService(
  "menu.setSoldOut",
  async (
    ctx: TenantContext,
    branchId: string,
    target: SoldOutTarget,
    soldOut: boolean,
  ): Promise<void> => {
    requireAvailabilityAt(ctx, branchId);
    if (typeof soldOut !== "boolean") throw AppError.validation("Choose sold out or available.");
    const now = new Date();
    await mutateBranch(ctx, branchId, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (target.modifierId !== undefined) {
        requireUuid(target.modifierId, "extra");
        const [m] = await tx
          .select()
          .from(modifiers)
          .where(eq(modifiers.id, target.modifierId))
          .limit(1);
        if (!m) throw AppError.notFound("We could not find that extra.");
        if (!soldOut && m.available) {
          await tx
            .delete(branchModifierOverrides)
            .where(
              and(
                eq(branchModifierOverrides.branchId, branchId),
                eq(branchModifierOverrides.modifierId, m.id),
              ),
            );
        } else {
          await tx
            .insert(branchModifierOverrides)
            .values({
              organizationId: ctx.orgId,
              branchId,
              modifierId: m.id,
              available: !soldOut,
              soldOutAt: soldOut ? now : null,
            })
            .onConflictDoUpdate({
              target: [branchModifierOverrides.branchId, branchModifierOverrides.modifierId],
              set: { available: !soldOut, soldOutAt: soldOut ? now : null },
            });
        }
        await logChange(tx, ctx, {
          entityType: "group",
          entityId: m.groupId,
          entityName: m.name,
          action: soldOut ? "sold_out" : "available_again",
          branchId,
        });
        return;
      }
      let itemId: string;
      let variantId: string | null = null;
      let label: string;
      let orgAvailable: boolean;
      if (target.variantId !== undefined) {
        requireUuid(target.variantId, "size");
        const [v] = await tx
          .select()
          .from(itemVariants)
          .where(eq(itemVariants.id, target.variantId))
          .limit(1);
        if (!v) throw AppError.notFound("We could not find that size.");
        const [i] = await tx.select().from(menuItems).where(eq(menuItems.id, v.itemId)).limit(1);
        itemId = v.itemId;
        variantId = v.id;
        label = `${i?.name ?? "Dish"} (${v.name})`;
        orgAvailable = v.available;
      } else {
        requireUuid(target.itemId, "dish");
        const [i] = await tx
          .select()
          .from(menuItems)
          .where(eq(menuItems.id, target.itemId))
          .limit(1);
        if (!i) throw AppError.notFound("We could not find that dish.");
        itemId = i.id;
        label = i.name;
        orgAvailable = i.available;
      }
      await upsertOverride(
        tx,
        ctx,
        { branchId, itemId, variantId },
        soldOut
          ? { available: false, soldOutAt: now }
          : { available: orgAvailable ? null : true, soldOutAt: null },
      );
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: label,
        action: soldOut ? "sold_out" : "available_again",
        branchId,
      });
    });
  },
);

/** Sold out at every outlet. Needs the availability permission at every outlet. */
export const setSoldOutEverywhere = defineService(
  "menu.setSoldOutEverywhere",
  async (ctx: TenantContext, target: SoldOutTarget, soldOut: boolean): Promise<void> => {
    if (ctx.kind !== "admin" && branchesWith(ctx, "menu.availability") !== "*") {
      throw AppError.forbidden(
        "You do not have access to mark dishes sold out everywhere. Ask an Admin to update your access level.",
      );
    }
    const now = new Date();
    await mutateCatalogue(ctx, async (tx) => {
      const stamp = { available: !soldOut, soldOutAt: soldOut ? now : null };
      if (target.modifierId !== undefined) {
        requireUuid(target.modifierId, "extra");
        const rows = await tx
          .update(modifiers)
          .set(stamp)
          .where(eq(modifiers.id, target.modifierId))
          .returning({ id: modifiers.id, name: modifiers.name });
        if (rows.length === 0) throw AppError.notFound("We could not find that extra.");
        await tx
          .delete(branchModifierOverrides)
          .where(eq(branchModifierOverrides.modifierId, target.modifierId));
        await logChange(tx, ctx, {
          entityType: "group",
          entityId: null,
          entityName: rows[0]?.name ?? "Extra",
          action: soldOut ? "sold_out_everywhere" : "available_again_everywhere",
        });
        return;
      }
      if (target.variantId !== undefined) {
        requireUuid(target.variantId, "size");
        const rows = await tx
          .update(itemVariants)
          .set(stamp)
          .where(eq(itemVariants.id, target.variantId))
          .returning({ itemId: itemVariants.itemId, name: itemVariants.name });
        if (rows.length === 0) throw AppError.notFound("We could not find that size.");
        await clearOutletAvailability(tx, { variantId: target.variantId });
        await logChange(tx, ctx, {
          entityType: "item",
          entityId: rows[0]?.itemId ?? null,
          entityName: rows[0]?.name ?? "Size",
          action: soldOut ? "sold_out_everywhere" : "available_again_everywhere",
        });
        return;
      }
      requireUuid(target.itemId, "dish");
      const rows = await tx
        .update(menuItems)
        .set(stamp)
        .where(eq(menuItems.id, target.itemId))
        .returning({ id: menuItems.id, name: menuItems.name });
      if (rows.length === 0) throw AppError.notFound("We could not find that dish.");
      // Everywhere means everywhere: an outlet that had its own switch for this dish goes back to following the restaurant.
      await clearOutletAvailability(tx, { itemId: target.itemId });
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: rows[0]?.id ?? null,
        entityName: rows[0]?.name ?? "Dish",
        action: soldOut ? "sold_out_everywhere" : "available_again_everywhere",
      });
    });
  },
);

/* ---------- Daily reset setting ---------- */

export const getResetSoldOutDaily = defineService(
  "menu.getResetSoldOutDaily",
  async (ctx: TenantContext, branchId: string): Promise<boolean> => {
    requireBranchPermission(ctx, "menu.view", branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [row] = await tx
        .select()
        .from(branchMenuSettings)
        .where(eq(branchMenuSettings.branchId, branchId))
        .limit(1);
      return row?.resetSoldOutDaily ?? false;
    });
  },
);

export const setResetSoldOutDaily = defineService(
  "menu.setResetSoldOutDaily",
  async (ctx: TenantContext, branchId: string, enabled: boolean): Promise<void> => {
    requireBranchPermission(ctx, "menu.manage", branchId);
    if (typeof enabled !== "boolean") throw AppError.validation("Choose on or off.");
    await mutateBranch(ctx, branchId, async (tx) => {
      await assertBranchVisible(tx, branchId);
      await tx
        .insert(branchMenuSettings)
        .values({ organizationId: ctx.orgId, branchId, resetSoldOutDaily: enabled })
        .onConflictDoUpdate({
          target: branchMenuSettings.branchId,
          set: { resetSoldOutDaily: enabled },
        });
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: null,
        entityName: "Sold out reset",
        action: enabled ? "daily_reset_on" : "daily_reset_off",
        branchId,
      });
    });
  },
);
