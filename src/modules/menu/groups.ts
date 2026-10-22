import { asc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { logChange } from "./changelog";
import { requireCatalogue } from "./guard";
import { groupInputSchema, parseInput, type GroupInput, type ModifierInput } from "./input";
import { assertSameSet, maxOrder, ORDER_STEP } from "./order";
import { itemModifierGroups, menuItems, modifierGroups, modifiers } from "./schema";
import { mutateCatalogue } from "./scoped";
import { groupView, modifierView, type GroupView } from "./views";

/**
 * Extras groups (UX_3.2.1). A group has a name, a minimum and maximum, and a list of choices with an
 * optional extra price. Groups are reusable across dishes. The server enforces the limits when an order
 * is priced (HLD_3.1.3); here we only store them in a shape that makes sense.
 */

export async function replaceModifiers(
  tx: Tx,
  organizationId: string,
  groupId: string,
  inputs: readonly ModifierInput[],
): Promise<void> {
  const existing = await tx.select().from(modifiers).where(eq(modifiers.groupId, groupId));
  const known = new Set(existing.map((m) => m.id));
  for (const input of inputs) {
    if (input.id !== undefined && !known.has(requireUuid(input.id, "choice"))) {
      throw AppError.notFound("We could not find that choice.");
    }
  }
  const keep = new Set(inputs.flatMap((i) => (i.id ? [i.id] : [])));
  const removed = existing.filter((m) => !keep.has(m.id)).map((m) => m.id);
  if (removed.length > 0) await tx.delete(modifiers).where(inArray(modifiers.id, removed));
  for (const [index, input] of inputs.entries()) {
    const values = {
      name: input.name,
      priceDeltaPaise: input.priceDeltaPaise,
      available: input.available,
      ...(input.available ? { soldOutAt: null } : {}),
      sortOrder: index * ORDER_STEP,
    };
    if (input.id) {
      await tx.update(modifiers).set(values).where(eq(modifiers.id, input.id));
    } else {
      await tx.insert(modifiers).values({ ...values, organizationId, groupId });
    }
  }
}

export async function loadGroupView(tx: Tx, groupId: string): Promise<GroupView> {
  const [row] = await tx
    .select()
    .from(modifierGroups)
    .where(eq(modifierGroups.id, groupId))
    .limit(1);
  if (!row) throw AppError.notFound("We could not find that group of extras.");
  const mods = await tx
    .select()
    .from(modifiers)
    .where(eq(modifiers.groupId, groupId))
    .orderBy(asc(modifiers.sortOrder));
  const [count] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(itemModifierGroups)
    .where(eq(itemModifierGroups.groupId, groupId));
  return groupView(row, mods.map(modifierView), count?.n ?? 0);
}

export const createGroup = defineService(
  "menu.createGroup",
  async (ctx: TenantContext, raw: GroupInput): Promise<GroupView> => {
    requireCatalogue(ctx, "menu.manage");
    const input = parseInput(groupInputSchema, raw);
    return mutateCatalogue(ctx, async (tx) => {
      const [last] = await tx
        .select({ n: maxOrder(modifierGroups.sortOrder) })
        .from(modifierGroups);
      const [row] = await tx
        .insert(modifierGroups)
        .values({
          organizationId: ctx.orgId,
          name: input.name,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          sortOrder: (last?.n ?? -ORDER_STEP) + ORDER_STEP,
        })
        .returning();
      if (!row) throw new Error("Group insert returned no row");
      await replaceModifiers(tx, ctx.orgId, row.id, input.modifiers);
      await logChange(tx, ctx, {
        entityType: "group",
        entityId: row.id,
        entityName: row.name,
        action: "created",
        after: { name: row.name, choices: input.modifiers.map((m) => m.name) },
      });
      return loadGroupView(tx, row.id);
    });
  },
);

export const updateGroup = defineService(
  "menu.updateGroup",
  async (ctx: TenantContext, groupId: string, raw: GroupInput): Promise<GroupView> => {
    requireCatalogue(ctx, "menu.manage");
    const input = parseInput(groupInputSchema, raw);
    return mutateCatalogue(ctx, async (tx) => {
      requireUuid(groupId, "group of extras");
      const [before] = await tx
        .select()
        .from(modifierGroups)
        .where(eq(modifierGroups.id, groupId))
        .limit(1);
      if (!before) throw AppError.notFound("We could not find that group of extras.");
      await tx
        .update(modifierGroups)
        .set({ name: input.name, minSelect: input.minSelect, maxSelect: input.maxSelect })
        .where(eq(modifierGroups.id, groupId));
      await replaceModifiers(tx, ctx.orgId, groupId, input.modifiers);
      await logChange(tx, ctx, {
        entityType: "group",
        entityId: groupId,
        entityName: input.name,
        action: "updated",
        before: { name: before.name, minSelect: before.minSelect, maxSelect: before.maxSelect },
        after: { name: input.name, minSelect: input.minSelect, maxSelect: input.maxSelect },
      });
      return loadGroupView(tx, groupId);
    });
  },
);

/** Deleting a group removes it from every dish that used it. */
export const deleteGroup = defineService(
  "menu.deleteGroup",
  async (ctx: TenantContext, groupId: string): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(groupId, "group of extras");
      const [row] = await tx
        .select()
        .from(modifierGroups)
        .where(eq(modifierGroups.id, groupId))
        .limit(1);
      if (!row) throw AppError.notFound("We could not find that group of extras.");
      await tx.delete(modifierGroups).where(eq(modifierGroups.id, groupId));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "menu.deleted",
        entity: { type: "modifier_group", id: groupId },
        before: { name: row.name },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "group",
        entityId: groupId,
        entityName: row.name,
        action: "deleted",
        before: { name: row.name },
      });
    });
  },
);

export const attachGroup = defineService(
  "menu.attachGroup",
  async (ctx: TenantContext, itemId: string, groupId: string): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      requireUuid(groupId, "group of extras");
      const [item] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      const [group] = await tx
        .select()
        .from(modifierGroups)
        .where(eq(modifierGroups.id, groupId))
        .limit(1);
      if (!item) throw AppError.notFound("We could not find that dish.");
      if (!group) throw AppError.notFound("We could not find that group of extras.");
      const [last] = await tx
        .select({
          n: maxOrder(itemModifierGroups.sortOrder),
        })
        .from(itemModifierGroups)
        .where(eq(itemModifierGroups.itemId, itemId));
      await tx
        .insert(itemModifierGroups)
        .values({
          organizationId: ctx.orgId,
          itemId,
          groupId,
          sortOrder: (last?.n ?? -ORDER_STEP) + ORDER_STEP,
        })
        .onConflictDoNothing();
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: item.name,
        action: "extras_added",
        after: { group: group.name },
      });
    });
  },
);

export const detachGroup = defineService(
  "menu.detachGroup",
  async (ctx: TenantContext, itemId: string, groupId: string): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      requireUuid(groupId, "group of extras");
      const [item] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
      const [group] = await tx
        .select()
        .from(modifierGroups)
        .where(eq(modifierGroups.id, groupId))
        .limit(1);
      if (!item) throw AppError.notFound("We could not find that dish.");
      if (!group) throw AppError.notFound("We could not find that group of extras.");
      await tx
        .delete(itemModifierGroups)
        .where(
          sql`${itemModifierGroups.itemId} = ${itemId} and ${itemModifierGroups.groupId} = ${groupId}`,
        );
      await logChange(tx, ctx, {
        entityType: "item",
        entityId: itemId,
        entityName: item.name,
        action: "extras_removed",
        before: { group: group.name },
      });
    });
  },
);

export const reorderItemGroups = defineService(
  "menu.reorderItemGroups",
  async (ctx: TenantContext, itemId: string, orderedGroupIds: string[]): Promise<void> => {
    requireCatalogue(ctx, "menu.manage");
    await mutateCatalogue(ctx, async (tx) => {
      requireUuid(itemId, "dish");
      orderedGroupIds.forEach((g) => requireUuid(g, "group of extras"));
      const existing = await tx
        .select({ groupId: itemModifierGroups.groupId })
        .from(itemModifierGroups)
        .where(eq(itemModifierGroups.itemId, itemId))
        .orderBy(asc(itemModifierGroups.sortOrder));
      assertSameSet(
        orderedGroupIds,
        existing.map((r) => r.groupId),
        "group of extras",
      );
      for (const [index, groupId] of orderedGroupIds.entries()) {
        await tx
          .update(itemModifierGroups)
          .set({ sortOrder: index * ORDER_STEP })
          .where(
            sql`${itemModifierGroups.itemId} = ${itemId} and ${itemModifierGroups.groupId} = ${groupId}`,
          );
      }
    });
  },
);
