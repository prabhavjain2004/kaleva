import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { getUsersByIds } from "@/modules/identity";
import { tables } from "@/modules/tables/schema";
import { assertBranchVisible, listMemberships } from "@/modules/tenancy";
import { forTenant, loadTenantContextIn } from "./context";
import { can, type TenantContext } from "./evaluate";
import { tableWaiterAssignments } from "./schema";

/**
 * The waiter who looks after each table (issue #75). A manager sets it with `tables.manage`; a call or bill request from the
 * table is then shown first to that waiter, and still to everyone else who can answer it (the rule is in the orders module). A table
 * with no waiter behaves as it always has. Every assignment and removal is audited.
 */
const WAITER_PERMISSION = "service.requests.respond" as const;

export type WaiterAssignmentView = { tableId: string; userId: string; waiterName: string };
export type WaiterCandidate = { userId: string; name: string };

/** People at an outlet who may answer calls and bills there: active, and holding the right at that outlet. */
async function candidatesAt(tx: Tx, orgId: string, branchId: string): Promise<string[]> {
  const memberships = await listMemberships(tx);
  const eligible: string[] = [];
  for (const m of memberships) {
    if (m.status !== "active") continue;
    const person = await loadTenantContextIn(tx, { userId: m.userId, orgId });
    if (person && can(person, WAITER_PERMISSION, { branchId })) eligible.push(m.userId);
  }
  return eligible;
}

async function tableForManagement(tx: Tx, ctx: TenantContext, tableId: string) {
  const [table] = await tx
    .select({ id: tables.id, branchId: tables.branchId, label: tables.label, kind: tables.kind })
    .from(tables)
    .where(eq(tables.id, tableId))
    .limit(1);
  if (!table || table.kind !== "table") throw AppError.notFound("Table not found.");
  await assertBranchVisible(tx, table.branchId);
  if (!can(ctx, "tables.manage", { branchId: table.branchId })) {
    throw AppError.forbidden("You do not have permission to assign waiters to tables.");
  }
  return table;
}

export const assignWaiterToTable = defineService(
  "access.assignWaiterToTable",
  async (ctx: TenantContext, tableId: string, userId: string): Promise<void> => {
    const parsed = z.object({ tableId: z.string().uuid(), userId: z.string().uuid() }).safeParse({ tableId, userId });
    if (!parsed.success) throw AppError.validation("Choose a table and a waiter.");
    await forTenant(ctx, async (tx) => {
      const table = await tableForManagement(tx, ctx, parsed.data.tableId);
      const eligible = await candidatesAt(tx, ctx.orgId, table.branchId);
      if (!eligible.includes(parsed.data.userId)) {
        throw AppError.rule("That person does not work at this outlet or cannot answer calls and bills here.");
      }
      const [before] = await tx
        .select({ userId: tableWaiterAssignments.userId })
        .from(tableWaiterAssignments)
        .where(eq(tableWaiterAssignments.tableId, table.id))
        .limit(1);
      if (before?.userId === parsed.data.userId) return;
      await tx
        .insert(tableWaiterAssignments)
        .values({
          tableId: table.id,
          organizationId: ctx.orgId,
          branchId: table.branchId,
          userId: parsed.data.userId,
          createdBy: ctx.userId,
        })
        .onConflictDoUpdate({
          target: tableWaiterAssignments.tableId,
          set: { userId: parsed.data.userId, createdBy: ctx.userId, createdAt: new Date() },
        });
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: table.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "table.waiter_assigned",
        entity: { type: "table", id: table.id, name: table.label },
        before: before ? { userId: before.userId } : null,
        after: { userId: parsed.data.userId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const unassignWaiterFromTable = defineService(
  "access.unassignWaiterFromTable",
  async (ctx: TenantContext, tableId: string): Promise<void> => {
    const parsed = z.string().uuid().safeParse(tableId);
    if (!parsed.success) throw AppError.validation("Choose a table.");
    await forTenant(ctx, async (tx) => {
      const table = await tableForManagement(tx, ctx, parsed.data);
      const removed = await tx
        .delete(tableWaiterAssignments)
        .where(eq(tableWaiterAssignments.tableId, table.id))
        .returning({ userId: tableWaiterAssignments.userId });
      if (removed.length === 0) return;
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: table.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "table.waiter_unassigned",
        entity: { type: "table", id: table.id, name: table.label },
        before: { userId: removed[0]!.userId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/** Who looks after which table at an outlet. Anyone who can see tables, sessions or service requests there may read it. */
export const listAssignmentsForBranch = defineService(
  "access.listAssignmentsForBranch",
  async (ctx: TenantContext, branchId: string): Promise<WaiterAssignmentView[]> => {
    const rows = await forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const sees = ["tables.view", "sessions.view", "service.requests.view"] as const;
      if (!sees.some((permission) => can(ctx, permission, { branchId }))) {
        throw AppError.forbidden("You do not have permission to see tables.");
      }
      return tx
        .select({ tableId: tableWaiterAssignments.tableId, userId: tableWaiterAssignments.userId })
        .from(tableWaiterAssignments)
        .where(eq(tableWaiterAssignments.branchId, branchId));
    });
    const names = await getUsersByIds(rows.map((r) => r.userId));
    return rows.map((r) => ({ ...r, waiterName: names.get(r.userId)?.name ?? "Unknown" }));
  },
);

/** The people a manager can pick from for a table's waiter. */
export const listWaiterCandidates = defineService(
  "access.listWaiterCandidates",
  async (ctx: TenantContext, branchId: string): Promise<WaiterCandidate[]> => {
    const ids = await forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "tables.manage", { branchId })) {
        throw AppError.forbidden("You do not have permission to assign waiters to tables.");
      }
      return candidatesAt(tx, ctx.orgId, branchId);
    });
    const names = await getUsersByIds(ids);
    return ids
      .map((userId) => ({ userId, name: names.get(userId)?.name ?? "Unknown" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
);

/**
 * Takes a waiter off every table they can no longer serve: they were deactivated, lost access to the outlet, or lost the right to
 * answer calls. Called inside the transaction of any change to people's access, so an assignment never outlives the access.
 */
export async function reconcileWaiterAssignmentsTx(
  tx: Tx,
  actor: { orgId: string; userId?: string; requestId?: string | null },
): Promise<void> {
  const rows = await tx.select().from(tableWaiterAssignments);
  if (rows.length === 0) return;
  const stale: typeof rows = [];
  for (const userId of new Set(rows.map((r) => r.userId))) {
    const person = await loadTenantContextIn(tx, { userId, orgId: actor.orgId });
    for (const row of rows.filter((r) => r.userId === userId)) {
      if (!person || !can(person, WAITER_PERMISSION, { branchId: row.branchId })) stale.push(row);
    }
  }
  if (stale.length === 0) return;
  await tx.delete(tableWaiterAssignments).where(
    inArray(
      tableWaiterAssignments.tableId,
      stale.map((r) => r.tableId),
    ),
  );
  for (const row of stale) {
    await audit(tx, {
      organizationId: actor.orgId,
      branchId: row.branchId,
      actor: actor.userId ? { type: "staff", id: actor.userId } : { type: "system" },
      action: "table.waiter_unassigned",
      entity: { type: "table", id: row.tableId },
      before: { userId: row.userId },
      reason: "The person can no longer answer calls and bills at this outlet.",
      requestId: actor.requestId ?? null,
    });
  }
}
