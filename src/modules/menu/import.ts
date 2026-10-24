import { asc, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { listStationKeys } from "@/modules/stations";
import { listTaxRateNames } from "@/modules/taxes";
import { logChange } from "./changelog";
import { guardCell, toCsv } from "./csv";
import { replaceModifiers } from "./groups";
import { canCatalogue, requireCatalogue, requireMenuView } from "./guard";
import { replaceVariants } from "./items";
import {
  formatExtras,
  parseMenuCsv,
  CSV_COLUMNS,
  type ImportGroup,
  type ImportProblem,
} from "./menu-csv";
import { maxOrder, ORDER_STEP } from "./order";
import { withNoTax } from "./tax-names";
import {
  itemModifierGroups,
  itemVariants,
  menuCategories,
  menuItems,
  modifierGroups,
  modifiers,
} from "./schema";
import { mutateCatalogue } from "./scoped";

/**
 * Import and export (Tech_3.5.2, Tech_3.5.3, HLD_3.5.1). An import is checked first and applied all or
 * nothing: any problem in the file stops it before anything is written, and the apply step checks again
 * inside its own transaction, so a file that was fine a minute ago but is not now changes nothing.
 *
 * New dishes are published straight away, so a restaurant that brings its menu in does not have to open every dish
 * (A82). That needs the publish permission as well; without it they are added as drafts. A new dish with a size
 * priced at zero stays a draft, because a dish cannot be published without a price. A dish that already exists (same
 * category and name) is updated: its details are replaced, its sizes become the sizes in the file, and a group of
 * extras with the same name is replaced by the file's version. Its published or hidden state is left as it was.
 */
export type ImportSummary = {
  newCategories: number;
  newItems: number;
  updatedItems: number;
  sizes: number;
  sizesRemoved: number;
  /** New dishes that are live for guests as soon as the import is applied. */
  newPublished: number;
  /** New dishes kept as drafts because a size has no price. */
  needsPrice: number;
  newGroups: number;
  updatedGroups: number;
  /** Groups of extras that the file changes and that other dishes also use. */
  sharedGroupsChanged: { name: string; usedBy: number }[];
};

export type ImportPlan = {
  ok: boolean;
  errors: ImportProblem[];
  warnings: ImportProblem[];
  rowCount: number;
  itemCount: number;
  summary: ImportSummary;
};

const emptySummary = (): ImportSummary => ({
  newCategories: 0,
  newItems: 0,
  updatedItems: 0,
  sizes: 0,
  sizesRemoved: 0,
  newPublished: 0,
  needsPrice: 0,
  newGroups: 0,
  updatedGroups: 0,
  sharedGroupsChanged: [],
});

const lc = (s: string) => s.trim().toLowerCase();

function sameGroup(
  existing: {
    minSelect: number;
    maxSelect: number | null;
    choices: { name: string; priceDeltaPaise: number }[];
  },
  next: ImportGroup,
): boolean {
  return (
    existing.minSelect === next.minSelect &&
    existing.maxSelect === next.maxSelect &&
    JSON.stringify(existing.choices.map((c) => [lc(c.name), c.priceDeltaPaise])) ===
      JSON.stringify(next.choices.map((c) => [lc(c.name), c.priceDeltaPaise]))
  );
}

async function run(tx: Tx, ctx: TenantContext, csv: string, apply: boolean): Promise<ImportPlan> {
  // Two imports at the same moment would each create the categories the other is about to create. The second
  // waits for the first to commit and then sees what it made.
  if (apply)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`menu-import:${ctx.orgId}`}))`);
  const lookups = {
    taxRateNames: withNoTax(await listTaxRateNames(tx)),
    stationKeys: await listStationKeys(tx),
  };
  const parsed = parseMenuCsv(csv, lookups);
  const summary = emptySummary();
  const mayPublish = canCatalogue(ctx, "menu.publish");
  const base = {
    errors: parsed.errors,
    warnings: parsed.warnings,
    rowCount: parsed.rowCount,
    itemCount: parsed.items.length,
    summary,
  };
  if (parsed.errors.length > 0) return { ok: false, ...base };

  // What exists now.
  const cats = await tx.select().from(menuCategories);
  const items = await tx.select().from(menuItems);
  const variants = await tx.select().from(itemVariants);
  const groups = await tx.select().from(modifierGroups);
  const mods = await tx.select().from(modifiers).orderBy(asc(modifiers.sortOrder));
  const links = await tx.select().from(itemModifierGroups);
  const usage = new Map<string, number>();
  for (const l of links) usage.set(l.groupId, (usage.get(l.groupId) ?? 0) + 1);
  const modsByGroup = Map.groupBy(mods, (m) => m.groupId);

  // Categories, by lower-cased path. New ones get a placeholder id during planning.
  const catId = new Map<string, string>();
  for (const c of cats) {
    const parent = c.parentId ? cats.find((p) => p.id === c.parentId) : null;
    catId.set(parent ? `${lc(parent.name)}\u0000${lc(c.name)}` : lc(c.name), c.id);
  }
  const nextCatOrder = new Map<string | null, number>();
  const orderFor = (parentId: string | null) => {
    if (!nextCatOrder.has(parentId)) {
      const siblings = cats.filter((c) => (c.parentId ?? null) === parentId);
      nextCatOrder.set(
        parentId,
        siblings.reduce((m, c) => Math.max(m, c.sortOrder), -ORDER_STEP) + ORDER_STEP,
      );
    }
    const value = nextCatOrder.get(parentId) as number;
    nextCatOrder.set(parentId, value + ORDER_STEP);
    return value;
  };

  async function ensureCategory(
    name: string,
    parentId: string | null,
    parentKey: string | null,
  ): Promise<string> {
    const key = parentKey ? `${parentKey}\u0000${lc(name)}` : lc(name);
    const known = catId.get(key);
    if (known) return known;
    summary.newCategories += 1;
    if (!apply) {
      catId.set(key, `planned:${key}`);
      return `planned:${key}`;
    }
    const [row] = await tx
      .insert(menuCategories)
      .values({
        organizationId: ctx.orgId,
        name,
        parentId,
        status: "published",
        sortOrder: orderFor(parentId),
      })
      .returning({ id: menuCategories.id });
    if (!row) throw new Error("Category insert returned no row");
    catId.set(key, row.id);
    return row.id;
  }

  const groupByName = new Map(groups.map((g) => [lc(g.name), g]));
  const touchedGroups = new Map<string, string>(); // lower name -> id (or planned)
  const itemOrder = new Map<string, number>();
  const nextItemOrder = (categoryId: string) => {
    if (!itemOrder.has(categoryId)) {
      const own = items.filter((i) => i.categoryId === categoryId);
      itemOrder.set(
        categoryId,
        own.reduce((m, i) => Math.max(m, i.sortOrder), -ORDER_STEP) + ORDER_STEP,
      );
    }
    const value = itemOrder.get(categoryId) as number;
    itemOrder.set(categoryId, value + ORDER_STEP);
    return value;
  };

  async function ensureGroup(g: ImportGroup): Promise<string> {
    const known = touchedGroups.get(lc(g.name));
    if (known) return known;
    const existing = groupByName.get(lc(g.name));
    if (!existing) {
      summary.newGroups += 1;
      if (!apply) {
        touchedGroups.set(lc(g.name), `planned:${lc(g.name)}`);
        return `planned:${lc(g.name)}`;
      }
      const [row] = await tx
        .insert(modifierGroups)
        .values({
          organizationId: ctx.orgId,
          name: g.name,
          minSelect: g.minSelect,
          maxSelect: g.maxSelect,
          sortOrder:
            (await tx.select({ n: maxOrder(modifierGroups.sortOrder) }).from(modifierGroups))[0]!
              .n + ORDER_STEP,
        })
        .returning({ id: modifierGroups.id });
      if (!row) throw new Error("Group insert returned no row");
      await replaceModifiers(
        tx,
        ctx.orgId,
        row.id,
        g.choices.map((c) => ({
          name: c.name,
          priceDeltaPaise: c.priceDeltaPaise,
          available: true,
        })),
      );
      touchedGroups.set(lc(g.name), row.id);
      return row.id;
    }
    const current = {
      minSelect: existing.minSelect,
      maxSelect: existing.maxSelect,
      choices: (modsByGroup.get(existing.id) ?? []).map((m) => ({
        name: m.name,
        priceDeltaPaise: m.priceDeltaPaise,
      })),
    };
    if (!sameGroup(current, g)) {
      summary.updatedGroups += 1;
      const usedBy = usage.get(existing.id) ?? 0;
      if (usedBy > 0) summary.sharedGroupsChanged.push({ name: existing.name, usedBy });
      if (apply) {
        const oldByName = new Map((modsByGroup.get(existing.id) ?? []).map((m) => [lc(m.name), m]));
        await tx
          .update(modifierGroups)
          .set({ minSelect: g.minSelect, maxSelect: g.maxSelect })
          .where(eq(modifierGroups.id, existing.id));
        await replaceModifiers(
          tx,
          ctx.orgId,
          existing.id,
          g.choices.map((c) => ({
            ...(oldByName.get(lc(c.name)) ? { id: oldByName.get(lc(c.name))!.id } : {}),
            name: c.name,
            priceDeltaPaise: c.priceDeltaPaise,
            available: oldByName.get(lc(c.name))?.available ?? true,
          })),
        );
      }
    }
    touchedGroups.set(lc(g.name), existing.id);
    return existing.id;
  }

  for (const it of parsed.items) {
    const parentId = await ensureCategory(it.category, null, null);
    const categoryId = it.subcategory
      ? await ensureCategory(
          it.subcategory,
          parentId.startsWith("planned:") ? null : parentId,
          lc(it.category),
        )
      : parentId;
    const existing = categoryId.startsWith("planned:")
      ? undefined
      : items.find((i) => i.categoryId === categoryId && lc(i.name) === lc(it.name));
    summary.sizes += it.variants.length;

    let itemId: string | null = existing?.id ?? null;
    if (existing) {
      summary.updatedItems += 1;
      const old = variants.filter((v) => v.itemId === existing.id);
      const keep = new Set(it.variants.map((v) => lc(v.name)));
      summary.sizesRemoved += old.filter((v) => !keep.has(lc(v.name))).length;
    } else {
      summary.newItems += 1;
    }
    // A dish needs a price on every size before it can be published (the same rule as publishing by hand).
    const priced = it.variants.every((v) => v.pricePaise > 0);
    const publishIt = !existing && mayPublish && priced;
    if (publishIt) summary.newPublished += 1;
    else if (!existing && mayPublish) summary.needsPrice += 1;

    const groupIds: string[] = [];
    for (const g of it.extras) groupIds.push(await ensureGroup(g));

    if (!apply) continue;

    if (existing) {
      await tx
        .update(menuItems)
        .set({
          description: it.description ?? existing.description,
          dietaryMark: it.dietaryMark,
          taxRateName: it.taxRateName,
          stationKey: it.stationKey,
        })
        .where(eq(menuItems.id, existing.id));
    } else {
      const [row] = await tx
        .insert(menuItems)
        .values({
          organizationId: ctx.orgId,
          categoryId,
          name: it.name,
          description: it.description,
          dietaryMark: it.dietaryMark,
          taxRateName: it.taxRateName,
          stationKey: it.stationKey,
          status: publishIt ? "published" : "draft",
          sortOrder: nextItemOrder(categoryId),
        })
        .returning({ id: menuItems.id });
      if (!row) throw new Error("Item insert returned no row");
      itemId = row.id;
    }
    const oldByName = new Map(
      variants.filter((v) => v.itemId === itemId).map((v) => [lc(v.name), v]),
    );
    await replaceVariants(
      tx,
      ctx.orgId,
      itemId as string,
      it.variants.map((v) => {
        const old = oldByName.get(lc(v.name));
        return {
          ...(old ? { id: old.id } : {}),
          name: v.name,
          pricePaise: v.pricePaise,
          // A size that is sold out stays sold out: an import changes names and prices, not stock.
          available: old?.available ?? true,
        };
      }),
    );
    if (groupIds.length > 0) {
      await tx.delete(itemModifierGroups).where(eq(itemModifierGroups.itemId, itemId as string));
      for (const [index, groupId] of groupIds.entries()) {
        await tx.insert(itemModifierGroups).values({
          organizationId: ctx.orgId,
          itemId: itemId as string,
          groupId,
          sortOrder: index * ORDER_STEP,
        });
      }
    }
  }

  return { ok: true, ...base };
}

/** Checks a file and says what importing it would do. Writes nothing. */
export const previewMenuImport = defineService(
  "menu.previewMenuImport",
  async (ctx: TenantContext, csv: string): Promise<ImportPlan> => {
    requireCatalogue(ctx, "menu.manage");
    if (typeof csv !== "string") throw AppError.validation("Choose a file to import.");
    return forTenant(ctx, (tx) => run(tx, ctx, csv, false));
  },
);

/** Imports a checked file, all or nothing. Anything wrong in the file means nothing is written. */
export const applyMenuImport = defineService(
  "menu.applyMenuImport",
  async (ctx: TenantContext, csv: string): Promise<ImportPlan> => {
    requireCatalogue(ctx, "menu.manage");
    if (typeof csv !== "string") throw AppError.validation("Choose a file to import.");
    return mutateCatalogue(ctx, async (tx) => {
      const plan = await run(tx, ctx, csv, true);
      if (!plan.ok) {
        const first = plan.errors[0];
        throw AppError.validation(
          first
            ? `Row ${first.row}: ${first.message}`
            : "The file has problems. Nothing was imported.",
          { file: plan.errors.slice(0, 20).map((e) => `Row ${e.row}: ${e.message}`) },
        );
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "menu.imported",
        entity: { type: "menu_import" },
        after: { ...plan.summary, dishes: plan.itemCount },
        requestId: ctx.requestId ?? null,
      });
      await logChange(tx, ctx, {
        entityType: "import",
        entityId: null,
        entityName: `${plan.itemCount} dishes`,
        action: "imported",
        after: { ...plan.summary },
      });
      return plan;
    });
  },
);

/** The whole catalogue in the import format, so it can be edited in a spreadsheet and brought back (Tech_3.5.3). */
export const exportMenuCsv = defineService(
  "menu.exportMenuCsv",
  async (ctx: TenantContext): Promise<string> => {
    requireMenuView(ctx);
    return forTenant(ctx, async (tx) => {
      const cats = await tx.select().from(menuCategories).orderBy(asc(menuCategories.sortOrder));
      const items = await tx.select().from(menuItems).orderBy(asc(menuItems.sortOrder));
      const vars = await tx.select().from(itemVariants).orderBy(asc(itemVariants.sortOrder));
      const groups = await tx.select().from(modifierGroups);
      const mods = await tx.select().from(modifiers).orderBy(asc(modifiers.sortOrder));
      const links = await tx
        .select()
        .from(itemModifierGroups)
        .orderBy(asc(itemModifierGroups.sortOrder));
      const groupById = new Map(groups.map((g) => [g.id, g]));
      const modsByGroup = Map.groupBy(mods, (m) => m.groupId);
      const varsByItem = Map.groupBy(vars, (v) => v.itemId);
      const linksByItem = Map.groupBy(links, (l) => l.itemId);
      const catById = new Map(cats.map((c) => [c.id, c]));
      const ordered = [...items].sort(
        (a, b) =>
          (catById.get(a.categoryId)?.sortOrder ?? 0) -
            (catById.get(b.categoryId)?.sortOrder ?? 0) || a.sortOrder - b.sortOrder,
      );
      const rows: string[][] = [[...CSV_COLUMNS]];
      for (const item of ordered) {
        const cat = catById.get(item.categoryId);
        const parent = cat?.parentId ? catById.get(cat.parentId) : undefined;
        const extras = formatExtras(
          (linksByItem.get(item.id) ?? []).flatMap((l) => {
            const g = groupById.get(l.groupId);
            return g ? [{ ...g, modifiers: modsByGroup.get(g.id) ?? [] }] : [];
          }),
        );
        const itemVariantRows = varsByItem.get(item.id) ?? [];
        itemVariantRows.forEach((v, i) => {
          const first = i === 0;
          rows.push(
            [
              parent ? parent.name : (cat?.name ?? ""),
              parent ? (cat?.name ?? "") : "",
              item.name,
              first ? (item.description ?? "") : "",
              first ? item.dietaryMark.replace("_", "-") : "",
              v.name,
              (v.pricePaise / 100).toFixed(2).replace(/\.00$/, ""),
              first ? item.taxRateName : "",
              first ? item.stationKey : "",
              first ? extras : "",
              "",
            ].map(guardCell),
          );
        });
      }
      return toCsv(rows);
    });
  },
);
