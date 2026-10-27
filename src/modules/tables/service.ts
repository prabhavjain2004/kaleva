import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { isUuid, requireUuid } from "@/lib/id";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { assertBranchVisible } from "@/modules/tenancy";
import { hashToken } from "@/lib/crypto";
import { withScope } from "@/lib/db/scope";
import { newQrToken, openQrToken, qrUrl, renderQrSvg } from "./qr";
import { compareTableLabels, MAX_BULK_TABLES } from "./groups";
import { areas, qrCredentials, tables } from "./schema";

/**
 * Tables, areas and QR codes (PRD_2.4, Tech_2.4). A table has a label and a number of seats, belongs to an outlet and
 * optionally an area, and always has exactly one live QR credential. A disabled table accepts no new sessions or orders.
 * Rotating a code revokes the old one and issues a new one; people already ordering are not interrupted because their
 * access comes from a participant token, not from the QR (HLD_2.4.2).
 */
export type TableView = {
  id: string;
  branchId: string;
  areaId: string | null;
  areaName: string | null;
  label: string;
  seats: number;
  status: "enabled" | "disabled";
  hasLiveQr: boolean;
};

export type AreaView = { id: string; branchId: string; name: string; sortOrder: number };

const MAX_BULK = MAX_BULK_TABLES;

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

function requireTables(ctx: TenantContext, branchId: string, level: "view" | "manage" | "qr"): void {
  const permission = level === "view" ? "tables.view" : level === "manage" ? "tables.manage" : "qr.manage";
  if (!can(ctx, permission, { branchId }) && !(level === "view" && can(ctx, "sessions.view", { branchId }))) {
    throw AppError.forbidden("You do not have access to Tables. Ask an Admin to update your access level.");
  }
}

function fieldFail(message: string, field: string): never {
  throw AppError.validation(message, { [field]: [message] });
}

/* ---------- Areas ---------- */

export const listAreas = defineService("tables.listAreas", async (ctx: TenantContext, branchId: string): Promise<AreaView[]> => {
  requireTables(ctx, branchId, "view");
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const rows = await tx.select().from(areas).where(eq(areas.branchId, branchId)).orderBy(asc(areas.sortOrder), asc(areas.name));
    return rows.map((r) => ({ id: r.id, branchId: r.branchId, name: r.name, sortOrder: r.sortOrder }));
  });
});

const areaNameSchema = z.string().trim().min(2, "Give the area a name.").max(40);

export const createArea = defineService("tables.createArea", async (ctx: TenantContext, branchId: string, name: string): Promise<AreaView> => {
  requireTables(ctx, branchId, "manage");
  const parsed = areaNameSchema.safeParse(name);
  if (!parsed.success) fieldFail(parsed.error.issues[0]?.message ?? "Give the area a name.", "name");
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const count = await tx.select({ n: sql<number>`count(*)::int` }).from(areas).where(eq(areas.branchId, branchId));
    let row: typeof areas.$inferSelect | undefined;
    try {
      [row] = await tx.insert(areas).values({ organizationId: ctx.orgId, branchId, name: parsed.data as string, sortOrder: (count[0]?.n ?? 0) * 10 }).returning();
    } catch (e) {
      if (isUniqueViolation(e)) throw AppError.conflict("You already have an area with that name.");
      throw e;
    }
    if (!row) throw new Error("Area insert returned no row");
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "area.created", entity: { type: "area", id: row.id }, after: { name: row.name }, requestId: ctx.requestId ?? null });
    return { id: row.id, branchId, name: row.name, sortOrder: row.sortOrder };
  });
});

export const renameArea = defineService("tables.renameArea", async (ctx: TenantContext, areaId: string, name: string): Promise<void> => {
  const parsed = areaNameSchema.safeParse(name);
  if (!parsed.success) fieldFail(parsed.error.issues[0]?.message ?? "Give the area a name.", "name");
  await forTenant(ctx, async (tx) => {
    requireUuid(areaId, "area");
    const [before] = await tx.select().from(areas).where(eq(areas.id, areaId)).limit(1);
    if (!before) throw AppError.notFound("We could not find that area.");
    requireTables(ctx, before.branchId, "manage");
    try {
      await tx.update(areas).set({ name: parsed.data as string, updatedAt: new Date() }).where(eq(areas.id, areaId));
    } catch (e) {
      if (isUniqueViolation(e)) throw AppError.conflict("You already have an area with that name.");
      throw e;
    }
    await audit(tx, { organizationId: ctx.orgId, branchId: before.branchId, actor: { type: "staff", id: ctx.userId }, action: "area.updated", entity: { type: "area", id: areaId }, before: { name: before.name }, after: { name: parsed.data }, requestId: ctx.requestId ?? null });
  });
});

/** Removing an area keeps its tables: they simply have no area. */
export const deleteArea = defineService("tables.deleteArea", async (ctx: TenantContext, areaId: string): Promise<void> => {
  await forTenant(ctx, async (tx) => {
    requireUuid(areaId, "area");
    const [before] = await tx.select().from(areas).where(eq(areas.id, areaId)).limit(1);
    if (!before) throw AppError.notFound("We could not find that area.");
    requireTables(ctx, before.branchId, "manage");
    await tx.delete(areas).where(eq(areas.id, areaId));
    await audit(tx, { organizationId: ctx.orgId, branchId: before.branchId, actor: { type: "staff", id: ctx.userId }, action: "area.deleted", entity: { type: "area", id: areaId }, before: { name: before.name }, requestId: ctx.requestId ?? null });
  });
});

/* ---------- Tables ---------- */

async function assertAreaInBranch(tx: Tx, areaId: string | null | undefined, branchId: string): Promise<void> {
  if (!areaId) return;
  const [a] = await tx.select({ branchId: areas.branchId }).from(areas).where(eq(areas.id, areaId)).limit(1);
  if (!a || a.branchId !== branchId) throw AppError.notFound("We could not find that area.");
}

async function addCredential(tx: Tx, organizationId: string, branchId: string, tableId: string): Promise<string> {
  const t = newQrToken();
  const [row] = await tx
    .insert(qrCredentials)
    .values({ organizationId, branchId, tableId, tokenHash: t.hash, tokenEncrypted: t.encrypted })
    .returning({ id: qrCredentials.id });
  if (!row) throw new Error("QR credential insert returned no row");
  return row.id;
}

export const listTables = defineService("tables.listTables", async (ctx: TenantContext, branchId: string): Promise<TableView[]> => {
  requireTables(ctx, branchId, "view");
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const rows = await tx
      .select({ t: tables, areaName: areas.name, live: sql<boolean>`exists (select 1 from qr_credentials q where q.table_id = ${tables.id} and q.revoked_at is null)` })
      .from(tables)
      .leftJoin(areas, eq(areas.id, tables.areaId))
      .where(and(eq(tables.branchId, branchId), eq(tables.kind, "table")))
      .orderBy(asc(areas.sortOrder), asc(areas.name));
    // The database sorts labels as text ("Table 10" before "Table 2"), so labels are ordered here. Areas keep the order above.
    const areaRank = new Map<string | null, number>();
    for (const { t } of rows) if (!areaRank.has(t.areaId)) areaRank.set(t.areaId, areaRank.size);
    rows.sort((x, y) => (areaRank.get(x.t.areaId)! - areaRank.get(y.t.areaId)!) || compareTableLabels(x.t.label, y.t.label));
    return rows.map(({ t, areaName, live }) => ({ id: t.id, branchId: t.branchId, areaId: t.areaId, areaName, label: t.label, seats: t.seats, status: t.status as "enabled" | "disabled", hasLiveQr: live }));
  });
});

export const tableInputSchema = z.object({
  label: z.string().trim().min(1, "Give the table a name or number.").max(30),
  seats: z.number().int().min(1, "Seats must be at least 1.").max(100, "Seats can be at most 100."),
  areaId: z.uuid().nullable().optional(),
});

function failFrom(error: z.ZodError): never {
  const fields: Record<string, string[]> = {};
  for (const i of error.issues) (fields[i.path.join(".") || "_"] ??= []).push(i.message);
  throw AppError.validation("Check the highlighted fields.", fields);
}

export const createTable = defineService("tables.createTable", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<TableView> => {
  requireTables(ctx, branchId, "manage");
  const parsed = tableInputSchema.safeParse(raw);
  if (!parsed.success) failFrom(parsed.error);
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    await assertAreaInBranch(tx, parsed.data.areaId, branchId);
    let row: typeof tables.$inferSelect | undefined;
    try {
      [row] = await tx.insert(tables).values({ organizationId: ctx.orgId, branchId, areaId: parsed.data.areaId ?? null, label: parsed.data.label, seats: parsed.data.seats }).returning();
    } catch (e) {
      if (isUniqueViolation(e)) throw AppError.conflict("You already have a table with that name.");
      throw e;
    }
    if (!row) throw new Error("Table insert returned no row");
    await addCredential(tx, ctx.orgId, branchId, row.id);
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "table.created", entity: { type: "table", id: row.id }, after: { label: row.label, seats: row.seats }, requestId: ctx.requestId ?? null });
    return { id: row.id, branchId, areaId: row.areaId, areaName: null, label: row.label, seats: row.seats, status: "enabled", hasLiveQr: true };
  });
});

export const bulkTablesSchema = z.object({
  prefix: z.string().max(20).default("Table "),
  from: z.number().int().min(0).max(9999),
  to: z.number().int().min(0).max(9999),
  seats: z.number().int().min(1).max(100).default(4),
  areaId: z.uuid().nullable().optional(),
});

type TableSpec = { label: string; seats: number; areaId: string | null };

/** Inserts the tables and one live QR credential each. Refuses the whole batch when any name is taken. Runs inside the caller's transaction. */
async function insertTables(tx: Tx, ctx: TenantContext, branchId: string, specs: TableSpec[]): Promise<Array<{ id: string }>> {
  for (const areaId of new Set(specs.map((s) => s.areaId))) await assertAreaInBranch(tx, areaId, branchId);
  const existing = await tx.select({ label: tables.label }).from(tables).where(eq(tables.branchId, branchId));
  const taken = new Set(existing.map((e) => e.label.toLowerCase()));
  const clashes = specs.map((s) => s.label).filter((l) => taken.has(l.toLowerCase()));
  if (clashes.length > 0) {
    throw AppError.conflict(`These names already exist: ${clashes.slice(0, 5).join(", ")}${clashes.length > 5 ? " and more" : ""}. Choose a different range or name.`, { clashes });
  }
  let rows: Array<{ id: string }>;
  try {
    rows = await tx.insert(tables).values(specs.map((s) => ({ organizationId: ctx.orgId, branchId, areaId: s.areaId, label: s.label, seats: s.seats }))).returning({ id: tables.id });
  } catch (e) {
    if (isUniqueViolation(e)) throw AppError.conflict("Some of these table names were just added by someone else. Reload and choose a different range.");
    throw e;
  }
  for (const r of rows) await addCredential(tx, ctx.orgId, branchId, r.id);
  return rows;
}

/** "Tables 1 to 20": creates the rows and their QR credentials in one transaction, all or nothing (Tech_2.4.5). */
export const bulkCreateTables = defineService("tables.bulkCreateTables", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<{ created: number }> => {
  requireTables(ctx, branchId, "manage");
  const parsed = bulkTablesSchema.safeParse(raw);
  if (!parsed.success) failFrom(parsed.error);
  const { prefix, from, to, seats, areaId } = parsed.data;
  if (to < from) fieldFail("The last number must be at least the first number.", "to");
  const count = to - from + 1;
  if (count > MAX_BULK) fieldFail(`You can add up to ${MAX_BULK} tables at a time.`, "to");
  const labels = Array.from({ length: count }, (_, i) => `${prefix}${from + i}`.trim());
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const rows = await insertTables(tx, ctx, branchId, labels.map((label) => ({ label, seats, areaId: areaId ?? null })));
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "table.created", entity: { type: "table", id: null }, after: { count, first: labels[0], last: labels[labels.length - 1], seats }, requestId: ctx.requestId ?? null });
    return { created: rows.length };
  });
});

export const tableGroupsSchema = z.object({
  prefix: z.string().max(20).default("Table "),
  /** Numbering starts here and runs straight through every group. */
  from: z.number().int().min(0).max(9999).default(1),
  groups: z
    .array(
      z.object({
        count: z.number().int("Enter how many tables, as a whole number.").min(1, "Enter how many tables.").max(MAX_BULK, `You can add up to ${MAX_BULK} tables at a time.`),
        seats: z.number().int().min(1, "Seats must be at least 1.").max(100, "Seats can be at most 100."),
        areaId: z.uuid().nullable().optional(),
      }),
    )
    .min(1, "Enter how many tables you have.")
    .max(20, "You can add up to 20 sizes at a time."),
});

/**
 * "5 tables of 4 seats, then 6 tables of 6": several sizes in one go, numbered straight through (Table 1 to 5, then 6 to
 * 11). One transaction for all of them, so a clash or a bad row creates nothing.
 */
export const bulkCreateTableGroups = defineService("tables.bulkCreateTableGroups", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<{ created: number; seats: number }> => {
  requireTables(ctx, branchId, "manage");
  const parsed = tableGroupsSchema.safeParse(raw);
  if (!parsed.success) failFrom(parsed.error);
  const { prefix, from, groups } = parsed.data;
  const total = groups.reduce((sum, g) => sum + g.count, 0);
  if (total > MAX_BULK) fieldFail(`You can add up to ${MAX_BULK} tables at a time. You entered ${total}.`, "groups");
  const specs: TableSpec[] = [];
  let n = from;
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) specs.push({ label: `${prefix}${n++}`.trim(), seats: g.seats, areaId: g.areaId ?? null });
  }
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const rows = await insertTables(tx, ctx, branchId, specs);
    const seats = specs.reduce((sum, s) => sum + s.seats, 0);
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "table.created", entity: { type: "table", id: null }, after: { count: total, first: specs[0]?.label, last: specs[specs.length - 1]?.label, groups: groups.map((g) => ({ count: g.count, seats: g.seats })) }, requestId: ctx.requestId ?? null });
    return { created: rows.length, seats };
  });
});

/** Rename, change seats or area, or enable or disable a table. Disabled tables accept no new sessions or orders. */
export const updateTable = defineService(
  "tables.updateTable",
  async (ctx: TenantContext, tableId: string, patch: { label?: string; seats?: number; areaId?: string | null; status?: "enabled" | "disabled" }): Promise<void> => {
    await forTenant(ctx, async (tx) => {
      requireUuid(tableId, "table");
      const [before] = await tx.select().from(tables).where(eq(tables.id, tableId)).limit(1);
      if (!before) throw AppError.notFound("We could not find that table.");
      requireTables(ctx, before.branchId, "manage");
      const parsed = tableInputSchema.partial().safeParse({ label: patch.label, seats: patch.seats, areaId: patch.areaId });
      if (!parsed.success) failFrom(parsed.error);
      if (patch.status && patch.status !== "enabled" && patch.status !== "disabled") fieldFail("Choose enabled or disabled.", "status");
      if (patch.areaId !== undefined) await assertAreaInBranch(tx, patch.areaId, before.branchId);
      const set: Partial<typeof tables.$inferInsert> = { updatedAt: new Date() };
      if (patch.label !== undefined) set.label = patch.label.trim();
      if (patch.seats !== undefined) set.seats = patch.seats;
      if (patch.areaId !== undefined) set.areaId = patch.areaId;
      if (patch.status !== undefined) set.status = patch.status;
      try {
        await tx.update(tables).set(set).where(eq(tables.id, tableId));
      } catch (e) {
        if (isUniqueViolation(e)) throw AppError.conflict("You already have a table with that name.");
        throw e;
      }
      await audit(tx, { organizationId: ctx.orgId, branchId: before.branchId, actor: { type: "staff", id: ctx.userId }, action: "table.updated", entity: { type: "table", id: tableId }, before: { label: before.label, seats: before.seats, status: before.status, areaId: before.areaId }, after: { ...patch }, requestId: ctx.requestId ?? null });
    });
  },
);

/* ---------- QR codes ---------- */

export type TableQr = { tableId: string; label: string; url: string; svg: string };

async function liveCredential(tx: Tx, tableId: string) {
  const [row] = await tx.select().from(qrCredentials).where(and(eq(qrCredentials.tableId, tableId), isNull(qrCredentials.revokedAt))).limit(1);
  return row ?? null;
}

export const getTableQr = defineService("tables.getTableQr", async (ctx: TenantContext, tableId: string): Promise<TableQr> => {
  const found = await forTenant(ctx, async (tx) => {
    requireUuid(tableId, "table");
    const [t] = await tx.select().from(tables).where(eq(tables.id, tableId)).limit(1);
    if (!t) throw AppError.notFound("We could not find that table.");
    requireTables(ctx, t.branchId, "qr");
    const cred = await liveCredential(tx, tableId);
    if (!cred) throw AppError.notFound("This table has no active QR code. Replace the code to make a new one.");
    return { label: t.label, token: openQrToken(cred.tokenEncrypted) };
  });
  const url = qrUrl(found.token);
  return { tableId, label: found.label, url, svg: await renderQrSvg(url) };
});

/** Every live QR for an outlet, for the print sheet (Tech_2.4.4). */
export const listQrCards = defineService("tables.listQrCards", async (ctx: TenantContext, branchId: string, tableIds?: string[]): Promise<TableQr[]> => {
  requireTables(ctx, branchId, "qr");
  // A list of ids narrows the sheet. Anything that is not an id cannot match a table, so it is dropped.
  const wanted = tableIds && tableIds.length > 0 ? tableIds.filter(isUuid) : null;
  if (wanted && wanted.length === 0) return [];
  const rows = await forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const q = tx
      .select({ id: tables.id, label: tables.label, kind: tables.kind, enc: qrCredentials.tokenEncrypted })
      .from(tables)
      .innerJoin(qrCredentials, and(eq(qrCredentials.tableId, tables.id), isNull(qrCredentials.revokedAt)))
      .where(wanted ? and(eq(tables.branchId, branchId), inArray(tables.id, wanted)) : eq(tables.branchId, branchId))
      .orderBy(asc(tables.label));
    return q;
  });
  rows.sort((x, y) => compareTableLabels(x.label, y.label));
  return Promise.all(
    rows.map(async (r) => {
      const url = qrUrl(openQrToken(r.enc));
      // The hidden service point is shown to the owner as the Counter, not as "Walk-up".
      return { tableId: r.id, label: r.kind === "walk_up" ? COUNTER_QR_LABEL : r.label, url, svg: await renderQrSvg(url) };
    }),
  );
});

export const COUNTER_QR_LABEL = "Counter";

/** The Counter QR of an outlet for the owner to see and print, or null when it has not been made yet. Needs QR management. */
export const getCounterQr = defineService("tables.getCounterQr", async (ctx: TenantContext, branchId: string): Promise<TableQr | null> => {
  requireTables(ctx, branchId, "qr");
  const found = await forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const [row] = await tx
      .select({ id: tables.id, enc: qrCredentials.tokenEncrypted })
      .from(tables)
      .innerJoin(qrCredentials, and(eq(qrCredentials.tableId, tables.id), isNull(qrCredentials.revokedAt)))
      .where(and(eq(tables.branchId, branchId), eq(tables.kind, "walk_up")))
      .limit(1);
    return row ?? null;
  });
  if (!found) return null;
  const url = qrUrl(openQrToken(found.enc));
  return { tableId: found.id, label: COUNTER_QR_LABEL, url, svg: await renderQrSvg(url) };
});

/**
 * Replaces a table's code: the old code stops working for new scans at once and a new one is issued (PRD_2.4.2). The old row
 * is kept with `revoked_at` and `replaced_by`, so a scan of it can be recognised and answered with the neutral not-found page.
 */
export const rotateQr = defineService("tables.rotateQr", async (ctx: TenantContext, tableId: string): Promise<void> => {
  await forTenant(ctx, async (tx) => {
    requireUuid(tableId, "table");
    const [t] = await tx.select().from(tables).where(eq(tables.id, tableId)).limit(1);
    if (!t) throw AppError.notFound("We could not find that table.");
    requireTables(ctx, t.branchId, "qr");
    const old = await liveCredential(tx, tableId);
    if (old) await tx.update(qrCredentials).set({ revokedAt: new Date() }).where(eq(qrCredentials.id, old.id));
    let newId: string;
    try {
      newId = await addCredential(tx, ctx.orgId, t.branchId, tableId);
    } catch (e) {
      if (isUniqueViolation(e)) throw AppError.conflict("This code was just replaced by someone else. Reload and check the new code.");
      throw e;
    }
    if (old) await tx.update(qrCredentials).set({ replacedBy: newId }).where(eq(qrCredentials.id, old.id));
    await audit(tx, { organizationId: ctx.orgId, branchId: t.branchId, actor: { type: "staff", id: ctx.userId }, action: "qr.rotated", entity: { type: "table", id: tableId }, requestId: ctx.requestId ?? null });
  });
});

/** Switches a table's code off without replacing it. */
export const revokeQr = defineService("tables.revokeQr", async (ctx: TenantContext, tableId: string): Promise<void> => {
  await forTenant(ctx, async (tx) => {
    requireUuid(tableId, "table");
    const [t] = await tx.select().from(tables).where(eq(tables.id, tableId)).limit(1);
    if (!t) throw AppError.notFound("We could not find that table.");
    requireTables(ctx, t.branchId, "qr");
    const live = await liveCredential(tx, tableId);
    if (!live) return;
    await tx.update(qrCredentials).set({ revokedAt: new Date() }).where(eq(qrCredentials.id, live.id));
    await audit(tx, { organizationId: ctx.orgId, branchId: t.branchId, actor: { type: "staff", id: ctx.userId }, action: "qr.revoked", entity: { type: "table", id: tableId }, requestId: ctx.requestId ?? null });
  });
});

/** Number of tables with a live code in the outlets the caller can reach. Used by the go-live checklist. */
export async function countTablesWithLiveQr(tx: Tx): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(distinct ${tables.id})::int` })
    .from(tables)
    .innerJoin(qrCredentials, and(eq(qrCredentials.tableId, tables.id), isNull(qrCredentials.revokedAt)))
    .where(eq(tables.status, "enabled"));
  return row?.n ?? 0;
}

/** What a scan of a table QR code finds: where it is and which table. Nothing about people. */
export type ScannedTable = {
  organizationId: string;
  branchId: string;
  tableId: string;
  label: string;
  /** `table` for a real table. `walk_up` for the Counter QR, whose orders are separate, small-numbered and collected (counter-service.md). */
  kind: "table" | "walk_up" | "takeaway";
};

/**
 * Finds the table a scanned QR token belongs to (Tech_4.4.1). The token is hashed and the database lets this one lookup read
 * exactly that credential and nothing else. A token that is unknown, revoked, or belongs to a disabled table all answer the
 * same way, `null`, so nobody can probe which codes exist (HLD_4.4.2).
 */
export const resolveQrToken = defineService(
  "tables.resolveQrToken",
  async (token: string): Promise<ScannedTable | null> => {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
    const found = await withScope({ qrTokenHash: hashToken(token) }, async (tx) => {
      const [credential] = await tx
        .select({
          organizationId: qrCredentials.organizationId,
          branchId: qrCredentials.branchId,
          tableId: qrCredentials.tableId,
          revokedAt: qrCredentials.revokedAt,
        })
        .from(qrCredentials)
        .where(eq(qrCredentials.tokenHash, hashToken(token)))
        .limit(1);
      return credential && credential.revokedAt === null ? credential : null;
    });
    if (!found) return null;
    // Now that the restaurant is known, read the table inside that restaurant only.
    return withScope({ orgId: found.organizationId, branchIds: [found.branchId], readOnly: true }, async (tx) => {
      const [table] = await tx
        .select({ id: tables.id, label: tables.label, status: tables.status, kind: tables.kind })
        .from(tables)
        .where(eq(tables.id, found.tableId))
        .limit(1);
      if (!table || table.status !== "enabled") return null;
      return {
        organizationId: found.organizationId,
        branchId: found.branchId,
        tableId: table.id,
        label: table.label,
        kind: table.kind as ScannedTable["kind"],
      };
    });
  },
  { tenantScoped: false },
);

export type ServicePointKind = "walk_up" | "takeaway";

const SERVICE_POINT_LABELS: Record<ServicePointKind, string> = { walk_up: "Walk-up", takeaway: "Takeaway" };

/**
 * The hidden service point that walk-up or takeaway orders of an outlet belong to, created the first time it is needed. It is a
 * row in `tables` so that menus, tickets, bills and receipts keep working unchanged, but it has no QR code and never shows in
 * the tables list. Safe to call again and again, also from two requests at once.
 */
export async function ensureServicePoint(
  tx: Tx,
  at: { organizationId: string; branchId: string; kind: ServicePointKind },
): Promise<{ id: string; label: string }> {
  const find = async () => {
    const [row] = await tx
      .select({ id: tables.id, label: tables.label })
      .from(tables)
      .where(and(eq(tables.branchId, at.branchId), eq(tables.kind, at.kind)))
      .limit(1);
    return row ?? null;
  };
  const existing = await find();
  if (existing) return existing;
  // A real table may already be called "Takeaway". The service point then takes a longer name instead of failing.
  for (const label of [SERVICE_POINT_LABELS[at.kind], `${SERVICE_POINT_LABELS[at.kind]} counter`]) {
    const [created] = await tx
      .insert(tables)
      .values({ organizationId: at.organizationId, branchId: at.branchId, label, seats: 1, kind: at.kind })
      .onConflictDoNothing()
      .returning({ id: tables.id, label: tables.label });
    if (created) return created;
    // Another request created it first.
    const raced = await find();
    if (raced) return raced;
  }
  throw AppError.conflict("We could not set up the counter for this outlet. Try again.");
}

/**
 * The Counter QR of an outlet: the hidden walk-up service point plus one live QR credential, created if missing. Guests scan it to
 * order without a table; each order is its own session with its own small token (counter-service.md D2, D3). Safe to call again.
 * Runs inside the caller's transaction and checks nothing itself: callers prove the person may manage QR codes first.
 */
export async function ensureCounterQr(tx: Tx, at: { organizationId: string; branchId: string }): Promise<{ tableId: string }> {
  const point = await ensureServicePoint(tx, { ...at, kind: "walk_up" });
  const live = await liveCredential(tx, point.id);
  if (!live) {
    try {
      await addCredential(tx, at.organizationId, at.branchId, point.id);
    } catch (e) {
      // Another request made the code first. Either way the counter has exactly one live code.
      if (!isUniqueViolation(e)) throw e;
    }
  }
  return { tableId: point.id };
}

/** Creates the Counter QR for an outlet on request. Needs QR management; the outlet must be one the caller can reach. */
export const createCounterQr = defineService(
  "tables.createCounterQr",
  async (ctx: TenantContext, branchId: string): Promise<{ created: boolean }> => {
    requireTables(ctx, branchId, "qr");
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [existing] = await tx
        .select({ id: tables.id })
        .from(tables)
        .innerJoin(qrCredentials, and(eq(qrCredentials.tableId, tables.id), isNull(qrCredentials.revokedAt)))
        .where(and(eq(tables.branchId, branchId), eq(tables.kind, "walk_up")))
        .limit(1);
      if (existing) return { created: false };
      await ensureCounterQr(tx, { organizationId: ctx.orgId, branchId });
      await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "qr.counter_created", entity: { type: "branch", id: branchId }, requestId: ctx.requestId ?? null });
      return { created: true };
    });
  },
);

/** One table inside an existing transaction, for the order flow, which has already proved the restaurant (Tech_4.7.2). */
export async function readTableRow(
  tx: Tx,
  tableId: string,
): Promise<{ id: string; branchId: string; label: string; status: string; kind: "table" | "walk_up" | "takeaway" } | null> {
  const [row] = await tx
    .select({ id: tables.id, branchId: tables.branchId, label: tables.label, status: tables.status, kind: tables.kind })
    .from(tables)
    .where(eq(tables.id, tableId))
    .limit(1);
  return row ? { ...row, kind: row.kind as "table" | "walk_up" | "takeaway" } : null;
}
