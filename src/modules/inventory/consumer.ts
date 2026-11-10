import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { adoptOrganization } from "@/lib/db/scope";
import { emitEvent, registerOutboxConsumer, type OutboxEventRow } from "@/lib/outbox";
import { orderLines } from "@/modules/orders/schema";
import { isFlagEnabled } from "@/modules/subscriptions";
import { ingredients, recipes, stockMovements } from "./schema";
import { addMovement, onHandMilli } from "./service";
import { AUTO_SOLD_OUT_FLAG, markSoldOutForIngredients, reachedZero } from "./sold-out";
import { formatQuantity, parseMilli } from "./units";

/**
 * Stock follows orders (Tech_9.1.2, PRD_9.1.2), when the restaurant has switched on automatic
 * deduction (the `inventory_auto_deduct` flag): stock is used when an order is confirmed and given
 * back if it is cancelled or rejected before preparation starts. Inventory never blocks an order,
 * so the balance may go below zero; low or negative stock is shown, not enforced. Each order uses
 * and restores its ingredients once however often its event is seen (unique index on the ledger).
 * A second opt-in flag (`inventory_auto_sold_out`) also marks the dishes that need an ingredient sold out when it reaches zero.
 */
export const AUTO_DEDUCT_FLAG = "inventory_auto_deduct";

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

type Need = Map<string, number>;

/** The ingredients one order needs, in thousandths, from the recipes of its dishes, sizes and extras. */
async function needsForOrder(tx: Tx, orderId: string): Promise<Need> {
  const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, orderId));
  const need: Need = new Map();
  const itemIds = [...new Set(lines.map((l) => l.itemId).filter((x): x is string => !!x))];
  if (itemIds.length === 0) return need;
  const all = await tx.select().from(recipes);
  const byItem = new Map<string, (typeof all)[number][]>();
  for (const r of all) {
    if (!itemIds.includes(r.menuItemId)) continue;
    byItem.set(r.menuItemId, [...(byItem.get(r.menuItemId) ?? []), r]);
  }
  for (const line of lines) {
    if (!line.itemId) continue;
    const chosen = new Set(line.modifiers.map((m) => m.id));
    for (const r of byItem.get(line.itemId) ?? []) {
      if (r.variantId && r.variantId !== line.variantId) continue;
      if (r.modifierId && !chosen.has(r.modifierId)) continue;
      need.set(
        r.ingredientId,
        (need.get(r.ingredientId) ?? 0) + parseMilli(r.quantityRequired) * line.quantity,
      );
    }
  }
  return need;
}

async function consume(tx: Tx, event: OutboxEventRow, orderId: string): Promise<void> {
  const branchId = event.branchId;
  if (!branchId) return;
  const need = await needsForOrder(tx, orderId);
  const crossed: { name: string; onHand: string; unit: string }[] = [];
  const depleted: string[] = [];
  const soldOutOn = await isFlagEnabled(tx, event.organizationId, AUTO_SOLD_OUT_FLAG);
  for (const [ingredientId, milli] of need) {
    if (milli <= 0) continue;
    const before = await onHandMilli(tx, ingredientId, branchId);
    const written = await addMovement(tx, {
      organizationId: event.organizationId,
      branchId,
      ingredientId,
      quantityMilli: -milli,
      reason: "order_consumed",
      referenceType: "order",
      referenceId: orderId,
      note: "Used by an order",
    });
    if (!written) continue;
    if (soldOutOn && reachedZero(before, before - milli)) depleted.push(ingredientId);
    const [ing] = await tx.select().from(ingredients).where(eq(ingredients.id, ingredientId)).limit(1);
    if (!ing || !ing.active) continue;
    const threshold = parseMilli(ing.minStockThreshold);
    const after = before - milli;
    if (threshold > 0 && before > threshold && after <= threshold) {
      crossed.push({ name: ing.name, onHand: formatQuantity(after), unit: ing.unit });
    }
  }
  if (depleted.length > 0) await markSoldOutForIngredients(tx, { organizationId: event.organizationId, branchId, ingredientIds: depleted });
  if (crossed.length > 0) {
    await emitEvent(tx, {
      organizationId: event.organizationId,
      branchId,
      type: "stock.low",
      aggregateType: "order",
      aggregateId: orderId,
      payload: { items: crossed },
      dedupeKey: `stock-low:${branchId}:${orderId}`,
    });
  }
}

async function restore(tx: Tx, event: OutboxEventRow, orderId: string): Promise<void> {
  if (!event.branchId) return;
  const used = await tx
    .select()
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.referenceType, "order"),
        eq(stockMovements.referenceId, orderId),
        eq(stockMovements.reason, "order_consumed"),
      ),
    );
  for (const m of used) {
    await addMovement(tx, {
      organizationId: event.organizationId,
      branchId: m.branchId,
      ingredientId: m.ingredientId,
      quantityMilli: -parseMilli(m.quantityChange),
      reason: "order_restored",
      referenceType: "order",
      referenceId: orderId,
      note: "Given back: the order was cancelled before preparation",
    });
  }
}

/** Call at the start of any job route that dispatches outbox events. Safe to call repeatedly. */
export function registerInventoryConsumer(): void {
  registerOutboxConsumer({
    name: "inventory",
    handles: (type) => type === "order.confirmed" || type === "order.status_changed",
    handle: async (tx, event) => {
      const p = (event.payload ?? {}) as Record<string, unknown>;
      if (p.isTest === true) return;
      const orderId = str(p.orderId) ?? event.aggregateId;
      let action: "consume" | "restore" | null = null;
      if (event.type === "order.confirmed") action = "consume";
      else if (p.toStatus === "confirmed") action = "consume";
      else if (
        (p.toStatus === "cancelled" || p.toStatus === "rejected") &&
        (p.fromStatus === "pending_confirmation" || p.fromStatus === "confirmed")
      ) {
        action = "restore";
      }
      if (!action) return;
      // The event came from our own outbox, so its restaurant can be trusted. Work inside it.
      await adoptOrganization(tx, event.organizationId);
      if (!(await isFlagEnabled(tx, event.organizationId, AUTO_DEDUCT_FLAG))) return;
      if (action === "consume") await consume(tx, event, orderId);
      else await restore(tx, event, orderId);
    },
  });
}
