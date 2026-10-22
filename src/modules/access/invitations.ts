import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { adoptOrganization, withScope } from "@/lib/db/scope";
import { hashToken, randomToken } from "@/lib/crypto";
import { sendEmail } from "@/lib/email";
import { invitationMessage } from "@/lib/email/templates";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { audit } from "@/modules/audit";
import { checkLimit } from "@/modules/subscriptions";
import {
  createVerifiedAccount,
  emailSchema,
  findUserByEmail,
  getUser,
  passwordSchema,
} from "@/modules/identity";
import {
  createMembership,
  findMembership,
  listBranchRows,
  readOrganization,
  updateMembership,
} from "@/modules/tenancy";
import { isPermissionId, summarisePermissions, type PermissionId } from "./catalog";
import { forTenant } from "./context";
import { can, holdsAll, reachableBranchIds, type TenantContext } from "./evaluate";
import {
  invitations,
  permissionSetItems,
  permissionSets,
  staffAssignmentBranches,
  staffAssignmentStations,
  staffAssignments,
} from "./schema";
import type { AssignmentInput } from "./team";
import { flatten } from "./sets";

/**
 * Invitations (Tech_1.5.1, PRD_1.5.2): expire after 72 hours, work once, and carry the access
 * level and scope the person will receive. The emailed token is never stored, only its hash.
 */
export const INVITATION_TTL_HOURS = 72;

export const inviteInputSchema = z
  .object({
    email: emailSchema,
    kind: z.enum(["admin", "staff"]).default("staff"),
    permissionSetId: z.uuid().optional(),
    allBranches: z.boolean().default(false),
    branchIds: z.array(z.uuid()).max(200).default([]),
    stationIds: z.array(z.uuid()).max(200).default([]),
  })
  .refine((v) => v.kind === "admin" || v.permissionSetId, {
    message: "Choose an access level.",
    path: ["permissionSetId"],
  });

export type InviteResult = { invitationId: string; token: string; expiresAt: Date };

function acceptUrl(token: string): string {
  return `${serverEnv().APP_URL.replace(/\/$/, "")}/accept/${token}`;
}

export const inviteTeamMember = defineService(
  "access.inviteTeamMember",
  async (ctx: TenantContext, raw: unknown): Promise<InviteResult> => {
    if (ctx.kind !== "admin" && !can(ctx, "staff.manage")) {
      throw AppError.forbidden(
        "You do not have access to Team. Ask an Admin to update your access level.",
      );
    }
    const parsed = inviteInputSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("Check the highlighted fields.", flatten(parsed.error));
    const input = parsed.data;
    if (input.kind === "admin" && ctx.kind !== "admin")
      throw AppError.forbidden("Only an Admin can invite an Admin.");
    await checkLimit(ctx, "staff");
    await enforceRateLimit(RULES.invitationSend, ctx.orgId);

    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 3_600_000);
    const mail = await forTenant(ctx, async (tx) => {
      let setName: string | null = null;
      if (input.kind === "staff" && input.permissionSetId) {
        const [set] = await tx
          .select({ id: permissionSets.id, name: permissionSets.name })
          .from(permissionSets)
          .where(eq(permissionSets.id, input.permissionSetId))
          .limit(1);
        if (!set) throw AppError.notFound("We could not find that access level.");
        setName = set.name;
        const items = await tx
          .select({ p: permissionSetItems.permission })
          .from(permissionSetItems)
          .where(eq(permissionSetItems.permissionSetId, set.id));
        assertGrantable(ctx, items.map((i) => i.p).filter(isPermissionId), input);
        await assertBranches(tx, ctx, input);
      }
      // Already on the team?
      const knownUser = await findUserByEmail(input.email);
      if (knownUser) {
        const existing = await findMembership(tx, knownUser.id, ctx.orgId);
        if (existing?.status === "active")
          throw AppError.conflict("That person is already on your team.");
      }
      // A newer invitation replaces older pending ones for the same address.
      await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.email, input.email),
            isNull(invitations.usedAt),
            isNull(invitations.revokedAt),
          ),
        );
      const [row] = await tx
        .insert(invitations)
        .values({
          organizationId: ctx.orgId,
          email: input.email,
          kind: input.kind,
          permissionSetId: input.kind === "staff" ? (input.permissionSetId ?? null) : null,
          allBranches: input.kind === "admin" ? true : input.allBranches,
          branchIds: input.kind === "admin" ? [] : input.branchIds,
          stationIds: input.kind === "admin" ? [] : input.stationIds,
          tokenHash: hashToken(token),
          expiresAt,
          invitedBy: ctx.userId,
        })
        .returning({ id: invitations.id });
      if (!row) throw new Error("Invitation insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "invitation.created",
        entity: { type: "invitation", id: row.id },
        after: {
          email: input.email,
          kind: input.kind,
          permissionSetId: input.permissionSetId ?? null,
        },
        requestId: ctx.requestId ?? null,
      });
      return { invitationId: row.id, setName };
    });

    // Sent after the invitation is committed. A failure to send never loses the invitation.
    const [org, inviter] = await Promise.all([
      readOrganization({ orgId: ctx.orgId, userId: ctx.userId }),
      getUser(ctx.userId),
    ]);
    await sendEmail(
      invitationMessage({
        to: input.email,
        restaurant: org?.name ?? "a restaurant",
        inviter: inviter?.name ?? "A team member",
        accessLevel: input.kind === "admin" ? "Admin" : (mail.setName ?? "Team member"),
        url: acceptUrl(token),
        expiresInDays: INVITATION_TTL_HOURS / 24,
      }),
    );
    return { invitationId: mail.invitationId, token, expiresAt };
  },
);

function assertGrantable(
  ctx: TenantContext,
  permissions: PermissionId[],
  input: AssignmentInput | z.infer<typeof inviteInputSchema>,
): void {
  if (ctx.kind === "admin") return;
  const branches = input.allBranches ? [undefined] : input.branchIds;
  for (const branchId of branches) {
    if (!holdsAll(ctx, permissions, branchId ? { branchId } : {})) {
      throw AppError.forbidden("You can only give access that you hold yourself.");
    }
  }
}

async function assertBranches(
  tx: Tx,
  ctx: TenantContext,
  input: { allBranches: boolean; branchIds: string[] },
): Promise<void> {
  if (!input.allBranches && input.branchIds.length === 0) {
    throw AppError.validation("Choose at least one outlet.", {
      branchIds: ["Choose at least one outlet."],
    });
  }
  if (input.allBranches) {
    if (ctx.kind !== "admin" && reachableBranchIds(ctx) !== "*") throw AppError.forbidden();
    return;
  }
  const rows = await listBranchRows(tx);
  const known = new Set(rows.map((r) => r.id));
  for (const b of input.branchIds)
    if (!known.has(b)) throw AppError.notFound("We could not find that outlet.");
  if (ctx.kind !== "admin") {
    const reach = reachableBranchIds(ctx);
    if (reach !== "*" && input.branchIds.some((b) => !reach.includes(b)))
      throw AppError.forbidden();
  }
}

export const revokeInvitation = defineService(
  "access.revokeInvitation",
  async (ctx: TenantContext, invitationId: string): Promise<void> => {
    if (ctx.kind !== "admin" && !can(ctx, "staff.manage")) throw AppError.forbidden();
    await forTenant(ctx, async (tx) => {
      const [row] = await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.id, invitationId),
            isNull(invitations.usedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id, email: invitations.email });
      if (!row) throw AppError.notFound("We could not find that invitation.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "invitation.revoked",
        entity: { type: "invitation", id: row.id },
        before: { email: row.email },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/* ---------- The accept page: no organisation yet, authority comes from the emailed token ---------- */

export type InvitationPreview = {
  email: string;
  restaurant: string;
  inviter: string | null;
  kind: "admin" | "staff";
  accessLevel: string;
  can: string[];
};

const tokenSchema = z.string().min(20).max(200);

type LoadedInvitation = typeof invitations.$inferSelect;

/** Looks up a usable invitation inside a transaction that already carries the token hash. */
async function usableInvitation(tx: Tx): Promise<LoadedInvitation> {
  const [inv] = await tx.select().from(invitations).limit(1);
  // One message for unknown, used, revoked and expired links: nothing is revealed about which.
  if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt.getTime() <= Date.now()) {
    throw AppError.notFound("This invitation has expired or was already used. Ask for a new one.");
  }
  return inv;
}

export const previewInvitation = defineService(
  "access.previewInvitation",
  async (token: string): Promise<InvitationPreview> => {
    const parsed = tokenSchema.safeParse(token);
    if (!parsed.success)
      throw AppError.notFound(
        "This invitation has expired or was already used. Ask for a new one.",
      );
    await enforceRateLimit(RULES.invitationAccept, hashToken(token).slice(0, 16));
    const hash = hashToken(token);
    const inv = await withScope({ inviteTokenHash: hash }, async (tx) => usableInvitation(tx));
    const org = await withScope(
      { inviteTokenHash: hash, orgId: inv.organizationId },
      async (tx) => {
        let accessLevel = "Admin";
        let can: string[] = ["Everything in this restaurant"];
        if (inv.kind === "staff" && inv.permissionSetId) {
          const [set] = await tx
            .select()
            .from(permissionSets)
            .where(eq(permissionSets.id, inv.permissionSetId))
            .limit(1);
          const items = set
            ? await tx
                .select({ p: permissionSetItems.permission })
                .from(permissionSetItems)
                .where(eq(permissionSetItems.permissionSetId, set.id))
            : [];
          accessLevel = set?.name ?? "Team member";
          can = summarisePermissions(items.map((i) => i.p).filter(isPermissionId)).can;
        }
        return { accessLevel, can };
      },
    );
    const [restaurant, inviter] = await Promise.all([
      readOrganization({ orgId: inv.organizationId }),
      inv.invitedBy ? getUser(inv.invitedBy) : Promise.resolve(null),
    ]);
    return {
      email: inv.email,
      restaurant: restaurant?.name ?? "a restaurant",
      inviter: inviter?.name ?? null,
      kind: inv.kind as "admin" | "staff",
      accessLevel: org.accessLevel,
      can: org.can,
    };
  },
);

/**
 * Accepts an invitation for a person who is already signed in. The invitation is for one email
 * address, and only that account can accept it.
 */
export const acceptInvitation = defineService(
  "access.acceptInvitation",
  async (token: string, userId: string): Promise<{ organizationId: string }> => {
    const parsed = tokenSchema.safeParse(token);
    if (!parsed.success)
      throw AppError.notFound(
        "This invitation has expired or was already used. Ask for a new one.",
      );
    await enforceRateLimit(RULES.invitationAccept, hashToken(token).slice(0, 16));
    const user = await getUser(userId);
    if (!user) throw AppError.unauthenticated();
    const hash = hashToken(token);
    return withScope({ inviteTokenHash: hash, userId }, async (tx) => {
      const inv = await usableInvitation(tx);
      if (inv.email.toLowerCase() !== user.email.toLowerCase()) {
        throw AppError.forbidden(
          "This invitation was sent to a different email address. Sign in with that address.",
        );
      }
      // Claim it atomically so two clicks cannot both succeed.
      const [claimed] = await tx
        .update(invitations)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(invitations.id, inv.id),
            isNull(invitations.usedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (!claimed)
        throw AppError.notFound(
          "This invitation has expired or was already used. Ask for a new one.",
        );
      await adoptOrganization(tx, inv.organizationId);
      const existing = await findMembership(tx, userId, inv.organizationId);
      if (existing?.status === "active") throw AppError.conflict("You are already on this team.");
      let membershipId: string;
      if (existing) {
        await updateMembership(tx, existing.id, {
          status: "active",
          kind: inv.kind as "admin" | "staff",
        });
        membershipId = existing.id;
        await tx.delete(staffAssignments).where(eq(staffAssignments.userId, userId));
      } else {
        const m = await createMembership(tx, {
          userId,
          organizationId: inv.organizationId,
          kind: inv.kind as "admin" | "staff",
        });
        membershipId = m.id;
      }
      if (inv.kind === "staff" && inv.permissionSetId) {
        const [a] = await tx
          .insert(staffAssignments)
          .values({
            organizationId: inv.organizationId,
            userId,
            permissionSetId: inv.permissionSetId,
            allBranches: inv.allBranches,
          })
          .returning({ id: staffAssignments.id });
        if (!a) throw new Error("Assignment insert returned no row");
        if (!inv.allBranches && inv.branchIds.length > 0) {
          await tx
            .insert(staffAssignmentBranches)
            .values(
              inv.branchIds.map((branchId) => ({
                assignmentId: a.id,
                branchId,
                organizationId: inv.organizationId,
              })),
            );
        }
        if (inv.stationIds.length > 0) {
          await tx
            .insert(staffAssignmentStations)
            .values(
              inv.stationIds.map((stationId) => ({
                assignmentId: a.id,
                stationId,
                organizationId: inv.organizationId,
              })),
            );
        }
      }
      await audit(tx, {
        organizationId: inv.organizationId,
        actor: { type: "staff", id: userId },
        action: "invitation.accepted",
        entity: { type: "invitation", id: inv.id },
        after: { membershipId, kind: inv.kind },
      });
      return { organizationId: inv.organizationId };
    });
  },
);

export const acceptSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  password: passwordSchema,
});

/** For a new person: creates a verified account for the invited address, then accepts. */
export const acceptInvitationWithNewAccount = defineService(
  "access.acceptInvitationWithNewAccount",
  async (
    token: string,
    raw: unknown,
  ): Promise<{ organizationId: string; userId: string; email: string }> => {
    const parsed = acceptSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("Check the highlighted fields.", flatten(parsed.error));
    const preview = await previewInvitation(token);
    const account = await createVerifiedAccount({
      name: parsed.data.name,
      email: preview.email,
      password: parsed.data.password,
    });
    const { organizationId } = await acceptInvitation(token, account.id);
    return { organizationId, userId: account.id, email: preview.email };
  },
);
