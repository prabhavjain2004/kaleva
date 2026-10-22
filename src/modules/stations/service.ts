import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { assertBranchVisible } from "@/modules/tenancy";
import { stations } from "./schema";

/**
 * Preparation stations, shown as "kitchen counters" (PRD_2.5.1, Tech_2.5.1). Menu items point at a station key and each
 * outlet maps keys to its own stations. Every outlet has exactly one default station, which cannot be removed. An outlet
 * with one counter shows no station screens (HLD_2.5.2).
 */
export type StationView = { id: string; branchId: string; key: string; name: string; sortOrder: number; isDefault: boolean };

const DEFAULT_KEY = "kitchen";

function view(r: typeof stations.$inferSelect): StationView {
  return { id: r.id, branchId: r.branchId, key: r.key, name: r.name, sortOrder: r.sortOrder, isDefault: r.isDefault };
}

export function slugKey(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return /^[a-z]/.test(base) ? base : `c_${base}`.slice(0, 24);
}

export const stationInputSchema = z.object({
  name: z.string().trim().min(2, "Give the counter a name.").max(40),
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{0,23}$/, "Use a short code of letters, numbers and underscores.")
    .optional(),
});

function requireManage(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "settings.manage", { branchId })) {
    throw AppError.forbidden("You do not have access to Kitchen counters. Ask an Admin to update your access level.");
  }
}

/** Creates the default counter for a new outlet. Called inside the outlet-creation transaction. */
export async function insertDefaultStation(tx: Tx, organizationId: string, branchId: string, name = "Kitchen"): Promise<string> {
  const [row] = await tx
    .insert(stations)
    .values({ organizationId, branchId, key: DEFAULT_KEY, name, sortOrder: 0, isDefault: true })
    .returning({ id: stations.id });
  if (!row) throw new Error("Station insert returned no row");
  return row.id;
}

/** Copies counters to a new outlet (Tech_2.2.4). Returns how many were copied. */
export async function copyStations(tx: Tx, organizationId: string, fromBranchId: string, toBranchId: string): Promise<number> {
  const rows = await tx.select().from(stations).where(eq(stations.branchId, fromBranchId)).orderBy(asc(stations.sortOrder));
  for (const r of rows) {
    await tx.insert(stations).values({ organizationId, branchId: toBranchId, key: r.key, name: r.name, sortOrder: r.sortOrder, isDefault: r.isDefault });
  }
  return rows.length;
}

export const listStations = defineService("stations.listStations", async (ctx: TenantContext, branchId: string): Promise<StationView[]> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view", { branchId }) && !can(ctx, "menu.view", { branchId }) && !can(ctx, "tickets.view", { branchId })) {
    throw AppError.forbidden("You do not have access to Kitchen counters. Ask an Admin to update your access level.");
  }
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const rows = await tx.select().from(stations).where(eq(stations.branchId, branchId)).orderBy(asc(stations.sortOrder), asc(stations.name));
    return rows.map(view);
  });
});

export const createStation = defineService("stations.createStation", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<StationView> => {
  requireManage(ctx, branchId);
  const parsed = stationInputSchema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the highlighted fields.", { name: parsed.error.issues.map((i) => i.message) });
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const existing = await tx.select({ n: sql<number>`count(*)::int` }).from(stations).where(eq(stations.branchId, branchId));
    const key = parsed.data.key ?? slugKey(parsed.data.name);
    const [row] = await tx
      .insert(stations)
      .values({ organizationId: ctx.orgId, branchId, key, name: parsed.data.name, sortOrder: (existing[0]?.n ?? 0) * 10 })
      .onConflictDoNothing({ target: [stations.branchId, stations.key] })
      .returning();
    if (!row) throw AppError.conflict("A counter with that code already exists. Use a different name or code.");
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "station.created", entity: { type: "station", id: row.id }, after: { key, name: row.name }, requestId: ctx.requestId ?? null });
    return view(row);
  });
});

export const renameStation = defineService("stations.renameStation", async (ctx: TenantContext, stationId: string, name: string): Promise<StationView> => {
  const parsed = stationInputSchema.shape.name.safeParse(name);
  if (!parsed.success) throw AppError.validation("Give the counter a name.", { name: parsed.error.issues.map((i) => i.message) });
  return forTenant(ctx, async (tx) => {
    requireUuid(stationId, "kitchen counter");
    const [before] = await tx.select().from(stations).where(eq(stations.id, stationId)).limit(1);
    if (!before) throw AppError.notFound("We could not find that kitchen counter.");
    requireManage(ctx, before.branchId);
    const [row] = await tx.update(stations).set({ name: parsed.data, updatedAt: new Date() }).where(eq(stations.id, stationId)).returning();
    if (!row) throw AppError.notFound("We could not find that kitchen counter.");
    await audit(tx, { organizationId: ctx.orgId, branchId: row.branchId, actor: { type: "staff", id: ctx.userId }, action: "station.updated", entity: { type: "station", id: row.id }, before: { name: before.name }, after: { name: row.name }, requestId: ctx.requestId ?? null });
    return view(row);
  });
});

/**
 * Removes a counter. The default counter cannot be removed. Menu items that point at the counter's key fall back
 * to the default counter (Phase 3 adds the check that lists them first).
 */
export const deleteStation = defineService("stations.deleteStation", async (ctx: TenantContext, stationId: string): Promise<void> => {
  await forTenant(ctx, async (tx) => {
    requireUuid(stationId, "kitchen counter");
    const [before] = await tx.select().from(stations).where(eq(stations.id, stationId)).limit(1);
    if (!before) throw AppError.notFound("We could not find that kitchen counter.");
    requireManage(ctx, before.branchId);
    if (before.isDefault) throw AppError.rule("The main kitchen counter cannot be removed. You can rename it.");
    await tx.delete(stations).where(and(eq(stations.id, stationId), eq(stations.isDefault, false)));
    await audit(tx, { organizationId: ctx.orgId, branchId: before.branchId, actor: { type: "staff", id: ctx.userId }, action: "station.deleted", entity: { type: "station", id: before.id }, before: { key: before.key, name: before.name }, requestId: ctx.requestId ?? null });
  });
});

/** The station screens are shown only when an outlet has more than one counter (HLD_2.5.2). */
export function stationScreensVisible(list: readonly { id: string }[]): boolean {
  return list.length > 1;
}

/** Counter keys in use across the organisation's outlets, so a menu item can only point at a real counter (Tech_3.1.1). */
export async function listStationKeys(tx: Tx): Promise<string[]> {
  const rows = await tx.selectDistinct({ key: stations.key }).from(stations).orderBy(asc(stations.key));
  return rows.map((r) => r.key);
}

/** The counters of one outlet, so the menu can fall back to the default counter for a key the outlet lacks. */
export async function listBranchStationKeys(tx: Tx, branchId: string): Promise<{ key: string; isDefault: boolean }[]> {
  const rows = await tx
    .select({ key: stations.key, isDefault: stations.isDefault })
    .from(stations)
    .where(eq(stations.branchId, branchId))
    .orderBy(asc(stations.sortOrder));
  return rows;
}
