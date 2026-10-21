import { expect } from "vitest";
import {
  acceptInvitation,
  acceptInvitationWithNewAccount,
  assignPermissionSet,
  createPermissionSet,
  createSetFromTemplate,
  deactivateMember,
  deletePermissionSet,
  getPermissionSet,
  inviteTeamMember,
  listPermissionSets,
  listTeam,
  previewInvitation,
  reactivateMember,
  removeAssignment,
  revokeInvitation,
  setMemberKind,
  updateAssignment,
  updatePermissionSet,
  type TenantContext,
} from "@/modules/access";
import {
  listMyOrganizations,
  getActiveOrganizationId,
  setActiveOrganization,
} from "@/modules/tenancy";
import { AppError } from "@/lib/errors";
import type { Tenant } from "../support/fixtures";

/**
 * The tenant-isolation registry (Tech_1.3.5). Every Server Action, Route Handler and service function
 * registered with the pipeline must appear here with a cross-tenant negative test, or an explicit
 * reason why none applies. `registry.test.ts` fails when an operation is missing or stale.
 *
 * Each test acts as tenant B against tenant A's identifiers and must be refused or return nothing.
 */
export type Fixture = {
  A: Tenant;
  B: Tenant;
  bCtx: TenantContext;
  aSetId: string;
  aAssignmentId: string;
  aInvitation: { id: string; token: string };
};

async function refused(
  promise: Promise<unknown>,
  codes: string[] = ["not_found", "forbidden"],
): Promise<void> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect(codes).toContain((e as AppError).code);
    return;
  }
  throw new Error("expected the cross-tenant call to be refused");
}

export type Entry =
  | { negative: (f: Fixture) => Promise<void>; exempt?: undefined }
  | { exempt: string; negative?: undefined };

const anySet = (f: Fixture) => ({
  permissionSetId: f.aSetId,
  allBranches: true,
  branchIds: [],
  stationIds: [],
});

export const REGISTRY: Record<string, Entry> = {
  "tenancy.listMyOrganizations": {
    negative: async (f) => {
      const mine = await listMyOrganizations(f.B.owner.id);
      expect(mine.map((m) => m.organizationId)).toEqual([f.B.orgId]);
    },
  },
  "tenancy.getActiveOrganizationId": {
    negative: async (f) => {
      // B's person asking about a session id that is A's returns nothing.
      expect(
        await getActiveOrganizationId("00000000-0000-7000-8000-000000000001", f.B.owner.id),
      ).toBeNull();
    },
  },
  "tenancy.setActiveOrganization": {
    negative: async (f) =>
      refused(
        setActiveOrganization("00000000-0000-7000-8000-000000000001", f.B.owner.id, f.A.orgId),
      ),
  },

  "access.listPermissionSets": {
    negative: async (f) => {
      const sets = await listPermissionSets(f.bCtx);
      expect(sets.some((s) => s.id === f.aSetId)).toBe(false);
    },
  },
  "access.getPermissionSet": { negative: async (f) => refused(getPermissionSet(f.bCtx, f.aSetId)) },
  "access.createPermissionSet": {
    negative: async (f) => {
      // It creates inside B only; A's sets are untouched.
      const before = (await listPermissionSets(f.A.ownerCtx)).length;
      await createPermissionSet(f.bCtx, {
        name: `Isolation ${Date.now()}`,
        permissions: [],
        limits: {},
      });
      expect((await listPermissionSets(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "access.createSetFromTemplate": {
    negative: async (f) => {
      const before = (await listPermissionSets(f.A.ownerCtx)).length;
      await createSetFromTemplate(f.bCtx, "waiter");
      expect((await listPermissionSets(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "access.updatePermissionSet": {
    negative: async (f) =>
      refused(
        updatePermissionSet(f.bCtx, f.aSetId, {
          name: "taken over",
          description: "",
          permissions: [],
          limits: {},
        }),
      ),
  },
  "access.deletePermissionSet": {
    negative: async (f) => refused(deletePermissionSet(f.bCtx, f.aSetId)),
  },
  "access.assignPermissionSet": {
    negative: async (f) => {
      await refused(assignPermissionSet(f.bCtx, f.B.cashier.id, anySet(f)));
      await refused(
        assignPermissionSet(f.bCtx, f.A.cashier.id, {
          ...anySet(f),
          permissionSetId: f.B.sets["cashier"] as string,
        }),
      );
    },
  },
  "access.updateAssignment": {
    negative: async (f) =>
      refused(
        updateAssignment(f.bCtx, f.aAssignmentId, {
          ...anySet(f),
          permissionSetId: f.B.sets["cashier"] as string,
        }),
      ),
  },
  "access.removeAssignment": {
    negative: async (f) => refused(removeAssignment(f.bCtx, f.aAssignmentId)),
  },
  "access.deactivateMember": {
    negative: async (f) => refused(deactivateMember(f.bCtx, f.A.cashier.id)),
  },
  "access.reactivateMember": {
    negative: async (f) => refused(reactivateMember(f.bCtx, f.A.cashier.id)),
  },
  "access.setMemberKind": {
    negative: async (f) => refused(setMemberKind(f.bCtx, f.A.cashier.id, "admin")),
  },
  "access.listTeam": {
    negative: async (f) => {
      const team = await listTeam(f.bCtx);
      expect(
        team.members.some((m) => m.userId === f.A.owner.id || m.userId === f.A.cashier.id),
      ).toBe(false);
      expect(team.invitations.some((i) => i.id === f.aInvitation.id)).toBe(false);
    },
  },
  "access.inviteTeamMember": {
    negative: async (f) => {
      const base = { email: "isolation@example.test", kind: "staff" as const, allBranches: false };
      await refused(
        inviteTeamMember(f.bCtx, { ...base, permissionSetId: f.aSetId, branchIds: [f.B.branchId] }),
      );
      await refused(
        inviteTeamMember(f.bCtx, {
          ...base,
          permissionSetId: f.B.sets["waiter"] as string,
          branchIds: [f.A.branchId],
        }),
      );
    },
  },
  "access.revokeInvitation": {
    negative: async (f) => refused(revokeInvitation(f.bCtx, f.aInvitation.id)),
  },
  "access.previewInvitation": {
    // Authority comes from the emailed token, not from a tenant. An unknown token reveals nothing.
    negative: async () => refused(previewInvitation("z".repeat(43)), ["not_found"]),
  },
  "access.acceptInvitation": {
    negative: async (f) =>
      refused(acceptInvitation(f.aInvitation.token, f.B.owner.id), ["forbidden"]),
  },
  "access.acceptInvitationWithNewAccount": {
    negative: async () =>
      refused(
        acceptInvitationWithNewAccount("z".repeat(43), {
          name: "Nobody",
          password: "correct horse battery staple",
        }),
        ["not_found"],
      ),
  },

  "onboarding.createOrganization": {
    exempt:
      "Creates a new tenant for the caller. It does not act on any existing tenant's identifiers.",
  },
  "platform.openSupportAccess": {
    exempt:
      "Super Admin realm. Not reachable with a restaurant credential. Covered by tests/integration/platform.test.ts.",
  },
  "platform.revokeSupportAccess": {
    exempt:
      "Super Admin realm. Not reachable with a restaurant credential. Covered by tests/integration/platform.test.ts.",
  },
};
