import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { branchItemOverrides, branchModifierOverrides } from "@/modules/menu/schema";
import { recipes } from "./schema";

/**
 * Opt-in rule (flag `inventory_auto_sold_out`): when an order uses up an ingredient at an outlet, every dish, size
 * or extra whose recipe needs that ingredient is marked sold out at that outlet, the same switch a manager flips by
 * hand. Only the moment stock reaches zero counts, so a manager who turns a dish back on keeps it on until stock
 * crosses zero again. Stock coming back does not turn a dish on by itself: that stays a manager's choice.
 */
export const AUTO_SOLD_OUT_FLAG = "inventory_auto_sold_out";

/** True when a movement took the balance from above zero to zero or below. */
export function reachedZero(beforeMilli: number, afterMilli: number): boolean {
  return beforeMilli > 0 && afterMilli <= 0;
}

type Target = { kind: "item" | "variant" | "modifier"; id: string; itemId?: string };

/** The dishes, sizes and extras whose recipes use any of these ingredients. Pure, so it can be unit tested. */
export function soldOutTargets(
  rows: { menuItemId: string; variantId: string | null; modifierId: string | null }[],
): Target[] {
  const seen = new Map<string, Target>();
  for (const r of rows) {
    const t: Target = r.modifierId
      ? { kind: "modifier", id: r.modifierId }
      : r.variantId
        ? { kind: "variant", id: r.variantId, itemId: r.menuItemId }
        : { kind: "item", id: r.menuItemId, itemId: r.menuItemId };
    seen.set(`${t.kind}:${t.id}`, t);
  }
  return [...seen.values()];
}

/** Marks what needs the given depleted ingredients sold out at one outlet. Safe to repeat. Returns how many were marked. */
export async function markSoldOutForIngredients(
  tx: Tx,
  input: { organizationId: string; branchId: string; ingredientIds: string[] },
): Promise<number> {
  if (input.ingredientIds.length === 0) return 0;
  const rows = await tx
    .select({ menuItemId: recipes.menuItemId, variantId: recipes.variantId, modifierId: recipes.modifierId })
    .from(recipes)
    .where(inArray(recipes.ingredientId, input.ingredientIds));
  const targets = soldOutTargets(rows);
  const now = new Date();
  for (const t of targets) {
    if (t.kind === "modifier") {
      await tx
        .insert(branchModifierOverrides)
        .values({ organizationId: input.organizationId, branchId: input.branchId, modifierId: t.id, available: false, soldOutAt: now })
        .onConflictDoUpdate({
          target: [branchModifierOverrides.branchId, branchModifierOverrides.modifierId],
          set: { available: false, soldOutAt: now },
        });
      continue;
    }
    const where = and(
      eq(branchItemOverrides.branchId, input.branchId),
      t.kind === "variant"
        ? eq(branchItemOverrides.variantId, t.id)
        : and(eq(branchItemOverrides.itemId, t.id), isNull(branchItemOverrides.variantId)),
    );
    const updated = await tx.update(branchItemOverrides).set({ available: false, soldOutAt: now }).where(where).returning({ id: branchItemOverrides.id });
    if (updated.length === 0) {
      await tx.insert(branchItemOverrides).values({
        organizationId: input.organizationId,
        branchId: input.branchId,
        itemId: t.itemId!,
        variantId: t.kind === "variant" ? t.id : null,
        available: false,
        soldOutAt: now,
      });
    }
  }
  return targets.length;
}
