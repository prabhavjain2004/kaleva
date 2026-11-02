import { cache } from "react";
import { cookies, headers } from "next/headers";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import { getStaffSessionFromHeaders, getUsersByIds, revokeSession, type StaffSession } from "@/modules/identity";
import {
  findMembership,
  getActiveOrganizationId,
  listMyOrganizations,
  readOrganization,
  setActiveOrganization,
} from "@/modules/tenancy";
import { ACTING_COOKIE, readActingToken } from "./acting";
import { isPermissionId, limitsSchema, type PermissionId } from "./catalog";
import { claimAtSignIn } from "./claim";
import { homeRouteFor, reachableBranchIds, type AssignmentScope, type TenantContext } from "./evaluate";
import {
  permissionSets,
  staffAssignmentBranches,
  staffAssignmentStations,
  staffAssignments,
  staffPins,
} from "./schema";

/**
 * Tenant context (Tech_1.3.1). Built from the session, an active membership and the staff
 * assignments, on every request. It never reads an organisation or outlet from the request
 * body, query or headers (HLD_1.3.2). Permission changes therefore apply on the next request.
 */

/** Loads the context for a person in an organisation, or null when they have no active membership there. */
export async function loadTenantContext(args: {
  userId: string;
  orgId: string;
  requestId?: string;
}): Promise<TenantContext | null> {
  return withScope({ userId: args.userId, orgId: args.orgId }, (tx) => loadTenantContextIn(tx, args));
}

/** The same, inside a transaction that is already open (to check what another person may do while a change is made). */
export async function loadTenantContextIn(
  tx: Tx,
  args: { userId: string; orgId: string; requestId?: string },
): Promise<TenantContext | null> {
  const membership = await findMembership(tx, args.userId, args.orgId);
  if (!membership || membership.status !== "active") return null;
  const base = {
    userId: args.userId,
    orgId: args.orgId,
    kind: membership.kind,
    isOwner: membership.isOwner,
    ...(args.requestId ? { requestId: args.requestId } : {}),
  } as const;
  if (membership.kind === "admin") return { ...base, assignments: [] };
  return { ...base, assignments: await loadAssignments(tx, args.userId) };
}

async function loadAssignments(tx: Tx, userId: string): Promise<AssignmentScope[]> {
  const rows = await tx.select().from(staffAssignments).where(eq(staffAssignments.userId, userId));
  if (rows.length === 0) return [];
  const assignmentIds = rows.map((r) => r.id);
  const setIds = [...new Set(rows.map((r) => r.permissionSetId))];
  const [branchRows, stationRows, setRows] = await Promise.all([
    tx
      .select()
      .from(staffAssignmentBranches)
      .where(inArray(staffAssignmentBranches.assignmentId, assignmentIds)),
    tx
      .select()
      .from(staffAssignmentStations)
      .where(inArray(staffAssignmentStations.assignmentId, assignmentIds)),
    tx.select().from(permissionSets).where(inArray(permissionSets.id, setIds)),
  ]);
  const unknown = new Set<string>();
  const permsBySet = new Map<string, Set<PermissionId>>();
  for (const set of setRows) {
    const granted = new Set<PermissionId>();
    for (const permission of set.permissions) {
      if (isPermissionId(permission)) granted.add(permission);
      else unknown.add(permission);
    }
    permsBySet.set(set.id, granted);
  }
  if (unknown.size > 0) logger.warn("unknown permissions ignored", { permissions: [...unknown] });
  const limitsBySet = new Map(setRows.map((s) => [s.id, limitsSchema.safeParse(s.limits)]));
  return rows.map((r) => {
    const parsed = limitsBySet.get(r.permissionSetId);
    return {
      assignmentId: r.id,
      permissionSetId: r.permissionSetId,
      permissions: permsBySet.get(r.permissionSetId) ?? new Set<PermissionId>(),
      limits: parsed?.success ? parsed.data : {},
      allBranches: r.allBranches,
      branchIds: branchRows.filter((b) => b.assignmentId === r.id).map((b) => b.branchId),
      stationIds: stationRows.filter((s) => s.assignmentId === r.id).map((s) => s.stationId),
    };
  });
}

/**
 * The scoped data layer for tenant work (Tech_1.3.2). Opens a transaction on which the organisation
 * and the reachable outlets are set, so row-level security applies to everything inside.
 */
export function forTenant<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withScope(
    { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) },
    fn,
  );
}

/* ---------- Session policy ---------- */

const DAY = 24 * 60 * 60 * 1000;

/** Station-only people (kitchen and counter devices) need long sessions (Tech_1.1.3). */
export function isStationOnly(ctx: TenantContext): boolean {
  if (ctx.kind !== "staff" || ctx.assignments.length === 0) return false;
  return ctx.assignments.every((a) =>
    [...a.permissions].every(
      (p) => p.startsWith("tickets.") || p === "orders.view" || p === "menu.availability",
    ),
  );
}

export function sessionLimits(ctx: TenantContext): { idleMs: number; absoluteMs: number } {
  return isStationOnly(ctx)
    ? { idleMs: 30 * DAY, absoluteMs: 90 * DAY }
    : { idleMs: 7 * DAY, absoluteMs: 30 * DAY };
}

export function sessionExpired(
  session: Pick<StaffSession, "createdAt" | "updatedAt">,
  ctx: TenantContext,
  now = Date.now(),
): boolean {
  const { idleMs, absoluteMs } = sessionLimits(ctx);
  return (
    now - session.updatedAt.getTime() > idleMs || now - session.createdAt.getTime() > absoluteMs
  );
}

/* ---------- Request entry points ---------- */

export type StaffRequest = {
  session: StaffSession;
  ctx: TenantContext | null;
  organizationCount: number;
  /** Set when a team member has taken over this shared device with their PIN (PRD section 2.1 C). `ctx` is then theirs. */
  acting?: { name: string; baseName: string };
};

/**
 * The staff member who has taken over this device, if the signed cookie says so and it still holds. They must still be an
 * active staff member (never an Admin) with a PIN. Otherwise the device simply stays on the account it signed in with.
 */
async function actingContext(
  session: StaffSession,
  orgId: string,
): Promise<{ ctx: TenantContext; name: string } | null> {
  let token: string | undefined;
  try {
    token = (await cookies()).get(ACTING_COOKIE)?.value;
  } catch {
    return null;
  }
  const claim = readActingToken(token, { sessionId: session.sessionId, organizationId: orgId });
  if (!claim || claim.userId === session.user.id) return null;
  const ctx = await loadTenantContext({ userId: claim.userId, orgId });
  if (!ctx || ctx.kind !== "staff") return null;
  const [pin] = await withScope({ orgId, userId: claim.userId }, (tx) =>
    tx
      .select({ id: staffPins.id })
      .from(staffPins)
      .where(and(eq(staffPins.organizationId, orgId), eq(staffPins.userId, claim.userId)))
      .limit(1),
  );
  if (!pin) return null;
  const names = await getUsersByIds([claim.userId]);
  return { ctx, name: names.get(claim.userId)?.name ?? "Team member" };
}

/**
 * Resolves who is calling and which organisation they act in, once per request. When the person
 * belongs to exactly one organisation it becomes active automatically; with several they must
 * choose (UX_1.1.1).
 */
export const resolveStaffRequest = cache(async (): Promise<StaffRequest | null> => {
  const session = await getStaffSessionFromHeaders(await headers());
  if (!session) return null;
  const mine = await listMyOrganizations(session.user.id);
  let activeId = await getActiveOrganizationId(session.sessionId, session.user.id);
  if (activeId && !mine.some((m) => m.organizationId === activeId)) activeId = null;
  if (!activeId && mine.length === 1 && mine[0]) {
    activeId = mine[0].organizationId;
    await setActiveOrganization(session.sessionId, session.user.id, activeId);
  }
  if (!activeId) return { session, ctx: null, organizationCount: mine.length };
  const ctx = await loadTenantContext({ userId: session.user.id, orgId: activeId });
  if (!ctx) return { session, ctx: null, organizationCount: mine.length };
  if (sessionExpired(session, ctx)) {
    await revokeSession(session.sessionId);
    return null;
  }
  const acting = await actingContext(session, activeId);
  if (acting) {
    return {
      session,
      ctx: { ...acting.ctx, ...(ctx.requestId ? { requestId: ctx.requestId } : {}) },
      organizationCount: mine.length,
      acting: { name: acting.name, baseName: session.user.name },
    };
  }
  return { session, ctx, organizationCount: mine.length };
});

/** For Server Actions and Route Handlers: the tenant context or a fail-closed error. */
export async function requireTenantContext(): Promise<TenantContext> {
  const req = await resolveStaffRequest();
  if (!req) throw AppError.unauthenticated();
  if (!req.ctx)
    throw new AppError("forbidden", "Choose a restaurant to continue.", {
      details: { reason: "choose_organization" },
    });
  return req.ctx;
}

export async function requireStaffSession(): Promise<StaffSession> {
  const req = await resolveStaffRequest();
  if (!req) throw AppError.unauthenticated();
  return req.session;
}

/**
 * Where a person should land right now: their organisation's first screen, a choice to make, or the
 * "create your restaurant" step. Server Actions redirect straight there: a redirect that itself
 * redirects (/app then /app/dashboard) leaves the address bar on the first hop after a soft navigation.
 */
export async function resolveLanding(session: StaffSession): Promise<string> {
  // Invitations waiting for this verified address are accepted by signing in.
  await claimAtSignIn(session.user);
  const mine = await listMyOrganizations(session.user.id);
  if (mine.length === 0) return "/app/new";
  let activeId = await getActiveOrganizationId(session.sessionId, session.user.id);
  if (activeId && !mine.some((m) => m.organizationId === activeId)) activeId = null;
  if (!activeId && mine.length === 1 && mine[0]) {
    activeId = mine[0].organizationId;
    await setActiveOrganization(session.sessionId, session.user.id, activeId);
  }
  if (!activeId) return "/choose-restaurant";
  const ctx = await loadTenantContext({ userId: session.user.id, orgId: activeId });
  if (!ctx) return "/choose-restaurant";
  const org = await readOrganization({ orgId: activeId, userId: session.user.id });
  return homeRouteFor(ctx, undefined, { multiOutlet: org?.outletMode === "multi" });
}
