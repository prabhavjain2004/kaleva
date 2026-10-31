import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forUser, withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { branches, organizationMemberships, organizations, sessionOrganizations } from "./schema";

/**
 * Tenancy services (Tech_1.2). A person may belong to several organisations. The active one is
 * stored server-side against the session and re-checked against an active membership on every
 * request (see access/context.ts), so it carries no authority by itself.
 */
export type MyOrganization = {
  organizationId: string;
  name: string;
  kind: "admin" | "staff";
  isOwner: boolean;
};

export const listMyOrganizations = defineService(
  "tenancy.listMyOrganizations",
  async (userId: string): Promise<MyOrganization[]> =>
    forUser(userId, async (tx) => {
      const rows = await tx
        .select({
          organizationId: organizations.id,
          name: organizations.name,
          kind: organizationMemberships.kind,
          isOwner: organizationMemberships.isOwner,
        })
        .from(organizationMemberships)
        .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
        .where(
          and(
            eq(organizationMemberships.userId, userId),
            eq(organizationMemberships.status, "active"),
            eq(organizations.status, "active"),
          ),
        )
        .orderBy(organizations.name);
      return rows.map((r) => ({ ...r, kind: r.kind as "admin" | "staff" }));
    }),
);

export const getActiveOrganizationId = defineService(
  "tenancy.getActiveOrganizationId",
  async (sessionId: string, userId: string): Promise<string | null> =>
    forUser(userId, async (tx) => {
      const [row] = await tx
        .select({ organizationId: sessionOrganizations.organizationId })
        .from(sessionOrganizations)
        .where(eq(sessionOrganizations.sessionId, sessionId))
        .limit(1);
      return row?.organizationId ?? null;
    }),
);

/**
 * Switching revalidates the membership (PRD_1.2.2). A person with no active membership in the
 * organisation gets "not found", the same as for an organisation that does not exist.
 */
export const setActiveOrganization = defineService(
  "tenancy.setActiveOrganization",
  async (sessionId: string, userId: string, organizationId: string): Promise<void> =>
    forUser(userId, async (tx) => {
      const [membership] = await tx
        .select({ id: organizationMemberships.id })
        .from(organizationMemberships)
        .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
        .where(
          and(
            eq(organizationMemberships.userId, userId),
            eq(organizationMemberships.organizationId, organizationId),
            eq(organizationMemberships.status, "active"),
            eq(organizations.status, "active"),
          ),
        )
        .limit(1);
      if (!membership) throw AppError.notFound("We could not find that restaurant.");
      await tx
        .insert(sessionOrganizations)
        .values({ sessionId, organizationId })
        .onConflictDoUpdate({
          target: sessionOrganizations.sessionId,
          set: { organizationId, updatedAt: new Date() },
        });
    }),
);

export type OrganizationSummary = {
  id: string;
  name: string;
  outletMode: "single" | "multi";
  status: string;
  /** `table`, `counter` or `both`; empty means `table`. */
  serviceStyle: string | null;
};

/** Reads the organisation the scope belongs to. Used inside `forTenant` transactions by other modules. */
export async function readOrganization(scope: {
  orgId: string;
  userId?: string;
}): Promise<OrganizationSummary | null> {
  return withScope({ orgId: scope.orgId, userId: scope.userId ?? undefined }, async (tx) => {
    const [row] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        outletMode: organizations.outletMode,
        status: organizations.status,
        serviceStyle: organizations.serviceStyle,
      })
      .from(organizations)
      .where(eq(organizations.id, scope.orgId))
      .limit(1);
    return row ? { ...row, outletMode: row.outletMode as "single" | "multi" } : null;
  });
}

export type BranchSummary = { id: string; name: string; timezone: string; status: string };

export async function listBranchesInScope(scope: {
  orgId: string;
  userId?: string;
  branchIds: "*" | readonly string[];
}): Promise<BranchSummary[]> {
  return withScope(
    { orgId: scope.orgId, userId: scope.userId, branchIds: scope.branchIds },
    async (tx) => {
      const rows = await tx
        .select({
          id: branches.id,
          name: branches.name,
          timezone: branches.timezone,
          status: branches.status,
        })
        .from(branches)
        .where(eq(branches.status, "active"))
        .orderBy(branches.name);
      if (scope.branchIds === "*") return rows;
      const allowed = new Set(scope.branchIds);
      return rows.filter((b) => allowed.has(b.id));
    },
  );
}

/** True when the person has any active membership. Used to decide whether sessions can be ended after deactivation. */
export async function countActiveMemberships(userId: string): Promise<number> {
  return forUser(userId, async (tx) => {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.userId, userId),
          eq(organizationMemberships.status, "active"),
        ),
      );
    return row?.n ?? 0;
  });
}

/* ---------- Transaction-level helpers used by other modules (access, onboarding) ---------- */

export type MembershipRow = {
  id: string;
  userId: string;
  organizationId: string;
  kind: "admin" | "staff";
  isOwner: boolean;
  status: "active" | "inactive";
};

function toMembership(r: typeof organizationMemberships.$inferSelect): MembershipRow {
  return {
    id: r.id,
    userId: r.userId,
    organizationId: r.organizationId,
    kind: r.kind as "admin" | "staff",
    isOwner: r.isOwner,
    status: r.status as "active" | "inactive",
  };
}

export async function findMembership(
  tx: Tx,
  userId: string,
  organizationId: string,
): Promise<MembershipRow | null> {
  const [row] = await tx
    .select()
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.userId, userId),
        eq(organizationMemberships.organizationId, organizationId),
      ),
    )
    .limit(1);
  return row ? toMembership(row) : null;
}

export async function listMemberships(tx: Tx): Promise<MembershipRow[]> {
  const rows = await tx
    .select()
    .from(organizationMemberships)
    .orderBy(organizationMemberships.createdAt);
  return rows.map(toMembership);
}

/**
 * Locks the active Admin memberships of the organisation for the rest of the transaction, so two
 * people cannot remove the last two Admins at the same moment (Tech_1.4.5).
 */
export async function lockActiveAdmins(tx: Tx): Promise<MembershipRow[]> {
  const rows = await tx
    .select()
    .from(organizationMemberships)
    .where(
      and(eq(organizationMemberships.kind, "admin"), eq(organizationMemberships.status, "active")),
    )
    .for("update");
  return rows.map(toMembership);
}

export async function createMembership(
  tx: Tx,
  input: { userId: string; organizationId: string; kind: "admin" | "staff"; isOwner?: boolean },
): Promise<MembershipRow> {
  const [row] = await tx
    .insert(organizationMemberships)
    .values({
      userId: input.userId,
      organizationId: input.organizationId,
      kind: input.kind,
      isOwner: input.isOwner ?? false,
    })
    .returning();
  if (!row) throw new Error("Membership insert returned no row");
  return toMembership(row);
}

export async function updateMembership(
  tx: Tx,
  membershipId: string,
  patch: { kind?: "admin" | "staff"; status?: "active" | "inactive" },
): Promise<void> {
  await tx
    .update(organizationMemberships)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(organizationMemberships.id, membershipId));
}

export async function createOrganizationRow(
  tx: Tx,
  input: { id: string; name: string; outletMode?: "single" | "multi" },
): Promise<void> {
  await tx
    .insert(organizations)
    .values({ id: input.id, name: input.name, outletMode: input.outletMode ?? "single" });
}

export async function createBranchRow(
  tx: Tx,
  input: { organizationId: string; name: string; timezone?: string; businessDayCutoff?: string },
): Promise<{ id: string }> {
  // The next outlet code is one more than the highest the restaurant has ever used. Outlets are archived, never deleted, so
  // a code is never handed out twice. Two outlets created at the same moment would pick the same code and the second insert
  // is refused by the unique index (organisation, code) rather than printing duplicate invoice numbers.
  const [highest] = await tx
    .select({ n: sql<number>`coalesce(max(substring(${branches.invoiceCode} from 2)::int), 0)::int` })
    .from(branches)
    .where(eq(branches.organizationId, input.organizationId));
  const [row] = await tx
    .insert(branches)
    .values({
      organizationId: input.organizationId,
      name: input.name,
      invoiceCode: `B${(highest?.n ?? 0) + 1}`,
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ...(input.businessDayCutoff ? { businessDayCutoff: input.businessDayCutoff } : {}),
    })
    .returning({ id: branches.id });
  if (!row) throw new Error("Branch insert returned no row");
  return row;
}

export async function listBranchRows(tx: Tx): Promise<BranchSummary[]> {
  return tx
    .select({
      id: branches.id,
      name: branches.name,
      timezone: branches.timezone,
      status: branches.status,
    })
    .from(branches)
    .orderBy(branches.name);
}
