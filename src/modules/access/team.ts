import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { getUsersByIds, revokeAllSessions } from "@/modules/identity";
import {
  countActiveMemberships,
  findMembership,
  listBranchRows,
  listMemberships,
  lockActiveAdmins,
  updateMembership,
} from "@/modules/tenancy";
import { isPermissionId, type PermissionId } from "./catalog";
import { forTenant } from "./context";
import { can, holdsAll, reachableBranchIds, type TenantContext } from "./evaluate";
import { flatten } from "./sets";
import { reconcileWaiterAssignmentsTx } from "./waiters";
import {
  invitations,
  permissionSets,
  staffAssignmentBranches,
  staffAssignmentStations,
  staffAssignments,
} from "./schema";

/**
 * Staff management (PRD_1.5, PRD_1.4.8). Guardrails enforced here, inside transactions:
 *  - nobody changes their own access or assigns themselves a set,
 *  - nobody gives more access than they hold,
 *  - the last active Admin cannot be removed, demoted or deactivated (checked with a row lock),
 *  - the Owner cannot be deactivated or demoted,
 *  - every id in a request must belong to the caller's organisation (row-level security makes a
 *    foreign id look like it does not exist).
 */
export const SELF_EDIT_MESSAGE = "You cannot change your own access. Ask another Admin.";
export const LAST_ADMIN_MESSAGE =
  "A restaurant needs at least one Admin. Make someone else an Admin first.";

function requireTeamManager(ctx: TenantContext): void {
  if (ctx.kind !== "admin" && !can(ctx, "staff.manage")) {
    throw AppError.forbidden(
      "You do not have access to Team. Ask an Admin to update your access level.",
    );
  }
}

export const assignmentInputSchema = z.object({
  permissionSetId: z.uuid(),
  allBranches: z.boolean().default(false),
  branchIds: z.array(z.uuid()).max(200).default([]),
  stationIds: z.array(z.uuid()).max(200).default([]),
});
export type AssignmentInput = z.infer<typeof assignmentInputSchema>;

async function loadSetPermissions(tx: Tx, setId: string): Promise<PermissionId[]> {
  const [set] = await tx
    .select({ permissions: permissionSets.permissions })
    .from(permissionSets)
    .where(eq(permissionSets.id, setId))
    .limit(1);
  if (!set) throw AppError.notFound("We could not find that access level.");
  return set.permissions.filter(isPermissionId);
}

/** Outlets must exist in the organisation and, for people who are not Admins, within the caller's own reach. */
async function validateBranchScope(
  tx: Tx,
  ctx: TenantContext,
  input: AssignmentInput,
): Promise<void> {
  if (!input.allBranches && input.branchIds.length === 0) {
    throw AppError.validation("Choose at least one outlet.", {
      branchIds: ["Choose at least one outlet."],
    });
  }
  const existing = await listBranchRows(tx);
  const known = new Set(existing.map((b) => b.id));
  if (input.allBranches) {
    if (ctx.kind !== "admin" && reachableBranchIds(ctx) !== "*") throw AppError.forbidden();
    return;
  }
  for (const b of input.branchIds)
    if (!known.has(b)) throw AppError.notFound("We could not find that outlet.");
  if (ctx.kind !== "admin") {
    const reach = reachableBranchIds(ctx);
    if (reach !== "*" && input.branchIds.some((b) => !reach.includes(b)))
      throw AppError.forbidden();
  }
}

/** The no-escalation rule: a person who is not an Admin can only give access they hold themselves. */
function assertCanGrant(
  ctx: TenantContext,
  permissions: PermissionId[],
  input: AssignmentInput,
): void {
  if (ctx.kind === "admin") return;
  const branches = input.allBranches ? [undefined] : input.branchIds;
  for (const branchId of branches) {
    if (!holdsAll(ctx, permissions, branchId ? { branchId } : {})) {
      throw AppError.forbidden("You can only give access that you hold yourself.");
    }
  }
}

async function writeAssignmentScope(
  tx: Tx,
  orgId: string,
  assignmentId: string,
  input: AssignmentInput,
): Promise<void> {
  await tx
    .delete(staffAssignmentBranches)
    .where(eq(staffAssignmentBranches.assignmentId, assignmentId));
  await tx
    .delete(staffAssignmentStations)
    .where(eq(staffAssignmentStations.assignmentId, assignmentId));
  if (!input.allBranches && input.branchIds.length > 0) {
    await tx
      .insert(staffAssignmentBranches)
      .values(
        input.branchIds.map((branchId) => ({ assignmentId, branchId, organizationId: orgId })),
      );
  }
  if (input.stationIds.length > 0) {
    await tx
      .insert(staffAssignmentStations)
      .values(
        input.stationIds.map((stationId) => ({ assignmentId, stationId, organizationId: orgId })),
      );
  }
}

async function requireStaffMember(tx: Tx, orgId: string, userId: string) {
  const m = await findMembership(tx, userId, orgId);
  if (!m) throw AppError.notFound("We could not find that team member.");
  return m;
}

export const assignPermissionSet = defineService(
  "access.assignPermissionSet",
  async (ctx: TenantContext, userId: string, raw: unknown): Promise<{ assignmentId: string }> => {
    requireTeamManager(ctx);
    const parsed = assignmentInputSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("Check the highlighted fields.", flatten(parsed.error));
    if (userId === ctx.userId) throw AppError.forbidden(SELF_EDIT_MESSAGE);
    return forTenant(ctx, async (tx) => {
      const member = await requireStaffMember(tx, ctx.orgId, userId);
      if (member.kind !== "staff") throw AppError.rule("Admins already have every permission.");
      if (member.status !== "active") throw AppError.rule("Reactivate this team member first.");
      const permissions = await loadSetPermissions(tx, parsed.data.permissionSetId);
      assertCanGrant(ctx, permissions, parsed.data);
      await validateBranchScope(tx, ctx, parsed.data);
      const [row] = await tx
        .insert(staffAssignments)
        .values({
          organizationId: ctx.orgId,
          userId,
          permissionSetId: parsed.data.permissionSetId,
          allBranches: parsed.data.allBranches,
        })
        .returning({ id: staffAssignments.id });
      if (!row) throw new Error("Assignment insert returned no row");
      await writeAssignmentScope(tx, ctx.orgId, row.id, parsed.data);
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "staff_assignment.created",
        entity: { type: "staff_assignment", id: row.id },
        after: {
          userId,
          permissionSetId: parsed.data.permissionSetId,
          allBranches: parsed.data.allBranches,
          branchIds: parsed.data.branchIds,
        },
        requestId: ctx.requestId ?? null,
      });
      return { assignmentId: row.id };
    });
  },
);

async function loadAssignmentTarget(tx: Tx, ctx: TenantContext, assignmentId: string) {
  const [a] = await tx
    .select()
    .from(staffAssignments)
    .where(eq(staffAssignments.id, assignmentId))
    .limit(1);
  if (!a) throw AppError.notFound("We could not find that access.");
  if (a.userId === ctx.userId) throw AppError.forbidden(SELF_EDIT_MESSAGE);
  return a;
}

export const updateAssignment = defineService(
  "access.updateAssignment",
  async (ctx: TenantContext, assignmentId: string, raw: unknown): Promise<void> => {
    requireTeamManager(ctx);
    const parsed = assignmentInputSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("Check the highlighted fields.", flatten(parsed.error));
    await forTenant(ctx, async (tx) => {
      const current = await loadAssignmentTarget(tx, ctx, assignmentId);
      // A person who is not an Admin cannot change access that is wider than their own.
      const currentPerms = await loadSetPermissions(tx, current.permissionSetId);
      assertCanGrant(ctx, currentPerms, {
        ...parsed.data,
        allBranches: current.allBranches,
        branchIds: parsed.data.branchIds,
      });
      const permissions = await loadSetPermissions(tx, parsed.data.permissionSetId);
      assertCanGrant(ctx, permissions, parsed.data);
      await validateBranchScope(tx, ctx, parsed.data);
      await tx
        .update(staffAssignments)
        .set({
          permissionSetId: parsed.data.permissionSetId,
          allBranches: parsed.data.allBranches,
          updatedAt: new Date(),
        })
        .where(eq(staffAssignments.id, assignmentId));
      await writeAssignmentScope(tx, ctx.orgId, assignmentId, parsed.data);
      // A waiter who no longer covers an outlet comes off its tables (issue #75).
      await reconcileWaiterAssignmentsTx(tx, { orgId: ctx.orgId, userId: ctx.userId, requestId: ctx.requestId ?? null });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "staff_assignment.updated",
        entity: { type: "staff_assignment", id: assignmentId },
        before: { permissionSetId: current.permissionSetId, allBranches: current.allBranches },
        after: {
          permissionSetId: parsed.data.permissionSetId,
          allBranches: parsed.data.allBranches,
          branchIds: parsed.data.branchIds,
        },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const removeAssignment = defineService(
  "access.removeAssignment",
  async (ctx: TenantContext, assignmentId: string): Promise<void> => {
    requireTeamManager(ctx);
    await forTenant(ctx, async (tx) => {
      const current = await loadAssignmentTarget(tx, ctx, assignmentId);
      const permissions = await loadSetPermissions(tx, current.permissionSetId);
      assertCanGrant(ctx, permissions, {
        permissionSetId: current.permissionSetId,
        allBranches: true,
        branchIds: [],
        stationIds: [],
      });
      await tx.delete(staffAssignments).where(eq(staffAssignments.id, assignmentId));
      await reconcileWaiterAssignmentsTx(tx, { orgId: ctx.orgId, userId: ctx.userId, requestId: ctx.requestId ?? null });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "staff_assignment.removed",
        entity: { type: "staff_assignment", id: assignmentId },
        before: { userId: current.userId, permissionSetId: current.permissionSetId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/* ---------- Membership state ---------- */

export const deactivateMember = defineService(
  "access.deactivateMember",
  async (ctx: TenantContext, userId: string, reason?: string): Promise<void> => {
    requireTeamManager(ctx);
    if (userId === ctx.userId)
      throw AppError.forbidden("You cannot deactivate yourself. Ask another Admin.");
    let endSessions = false;
    await forTenant(ctx, async (tx) => {
      const admins = await lockActiveAdmins(tx);
      const member = await requireStaffMember(tx, ctx.orgId, userId);
      if (member.status === "inactive") return;
      if (member.isOwner)
        throw AppError.forbidden("The Owner cannot be deactivated. Transfer ownership first.");
      if (member.kind === "admin") {
        if (ctx.kind !== "admin")
          throw AppError.forbidden("Only an Admin can deactivate an Admin.");
        if (admins.filter((a) => a.userId !== userId).length < 1)
          throw AppError.rule(LAST_ADMIN_MESSAGE);
      }
      await updateMembership(tx, member.id, { status: "inactive" });
      await reconcileWaiterAssignmentsTx(tx, { orgId: ctx.orgId, userId: ctx.userId, requestId: ctx.requestId ?? null });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "membership.deactivated",
        entity: { type: "membership", id: member.id },
        before: { status: "active" },
        after: { status: "inactive" },
        reason: reason ?? null,
        requestId: ctx.requestId ?? null,
      });
      endSessions = true;
    });
    // Permissions are checked on every request, so access ends at once. With no other active
    // membership the person's sessions are removed as well (Tech_1.5.2).
    if (endSessions && (await countActiveMemberships(userId)) === 0)
      await revokeAllSessions(userId);
  },
);

export const reactivateMember = defineService(
  "access.reactivateMember",
  async (ctx: TenantContext, userId: string): Promise<void> => {
    requireTeamManager(ctx);
    if (userId === ctx.userId) throw AppError.forbidden(SELF_EDIT_MESSAGE);
    await forTenant(ctx, async (tx) => {
      const member = await requireStaffMember(tx, ctx.orgId, userId);
      if (member.status === "active") return;
      if (member.kind === "admin" && ctx.kind !== "admin")
        throw AppError.forbidden("Only an Admin can reactivate an Admin.");
      await updateMembership(tx, member.id, { status: "active" });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "membership.reactivated",
        entity: { type: "membership", id: member.id },
        before: { status: "inactive" },
        after: { status: "active" },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/** Making someone an Admin, or an Admin an ordinary team member. Admins only. */
export const setMemberKind = defineService(
  "access.setMemberKind",
  async (ctx: TenantContext, userId: string, kind: "admin" | "staff"): Promise<void> => {
    if (ctx.kind !== "admin") throw AppError.forbidden("Only an Admin can change who is an Admin.");
    if (userId === ctx.userId) throw AppError.forbidden(SELF_EDIT_MESSAGE);
    await forTenant(ctx, async (tx) => {
      const admins = await lockActiveAdmins(tx);
      const member = await requireStaffMember(tx, ctx.orgId, userId);
      if (member.kind === kind) return;
      if (kind === "staff") {
        if (member.isOwner)
          throw AppError.forbidden("The Owner stays an Admin. Transfer ownership first.");
        if (member.status === "active" && admins.filter((a) => a.userId !== userId).length < 1)
          throw AppError.rule(LAST_ADMIN_MESSAGE);
      } else {
        // An Admin holds every permission, so earlier assignments are no longer needed.
        await tx.delete(staffAssignments).where(eq(staffAssignments.userId, userId));
      }
      await updateMembership(tx, member.id, { kind });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: kind === "admin" ? "membership.promoted" : "membership.demoted",
        entity: { type: "membership", id: member.id },
        before: { kind: member.kind },
        after: { kind },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/* ---------- Team list ---------- */

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  kind: "admin" | "staff";
  isOwner: boolean;
  status: "active" | "inactive";
  assignments: Array<{
    id: string;
    permissionSetId: string;
    permissionSetName: string;
    allBranches: boolean;
    branchIds: string[];
    stationIds: string[];
  }>;
};

export type PendingInvitation = {
  id: string;
  email: string;
  kind: "admin" | "staff";
  permissionSetName: string | null;
  expiresAt: Date;
  status: "invited" | "expired";
};

export type TeamView = { members: TeamMember[]; invitations: PendingInvitation[] };

export const listTeam = defineService(
  "access.listTeam",
  async (ctx: TenantContext): Promise<TeamView> => {
    if (ctx.kind !== "admin" && !can(ctx, "staff.view")) {
      throw AppError.forbidden(
        "You do not have access to Team. Ask an Admin to update your access level.",
      );
    }
    const { memberships, assignmentRows, branchRows, stationRows, setRows, inviteRows } =
      await forTenant(ctx, async (tx) => {
        const memberships = await listMemberships(tx);
        const assignmentRows = await tx.select().from(staffAssignments);
        const ids = assignmentRows.map((a) => a.id);
        const [branchRows, stationRows, setRows, inviteRows] = await Promise.all([
          ids.length
            ? tx
                .select()
                .from(staffAssignmentBranches)
                .where(inArray(staffAssignmentBranches.assignmentId, ids))
            : [],
          ids.length
            ? tx
                .select()
                .from(staffAssignmentStations)
                .where(inArray(staffAssignmentStations.assignmentId, ids))
            : [],
          tx.select({ id: permissionSets.id, name: permissionSets.name }).from(permissionSets),
          tx
            .select()
            .from(invitations)
            .where(and(isNull(invitations.usedAt), isNull(invitations.revokedAt))),
        ]);
        return { memberships, assignmentRows, branchRows, stationRows, setRows, inviteRows };
      });
    const users = await getUsersByIds(memberships.map((m) => m.userId));
    const setName = new Map(setRows.map((s) => [s.id, s.name]));
    const now = Date.now();
    return {
      members: memberships.map((m) => ({
        userId: m.userId,
        name: users.get(m.userId)?.name ?? "Unknown",
        email: users.get(m.userId)?.email ?? "",
        kind: m.kind,
        isOwner: m.isOwner,
        status: m.status,
        assignments: assignmentRows
          .filter((a) => a.userId === m.userId)
          .map((a) => ({
            id: a.id,
            permissionSetId: a.permissionSetId,
            permissionSetName: setName.get(a.permissionSetId) ?? "Unknown",
            allBranches: a.allBranches,
            branchIds: branchRows.filter((b) => b.assignmentId === a.id).map((b) => b.branchId),
            stationIds: stationRows.filter((s) => s.assignmentId === a.id).map((s) => s.stationId),
          })),
      })),
      invitations: inviteRows.map((i) => ({
        id: i.id,
        email: i.email,
        kind: i.kind as "admin" | "staff",
        permissionSetName: i.permissionSetId ? (setName.get(i.permissionSetId) ?? null) : null,
        expiresAt: i.expiresAt,
        status: i.expiresAt.getTime() > now ? ("invited" as const) : ("expired" as const),
      })),
    };
  },
);
