import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  INVITATION_TTL_HOURS,
  acceptInvitation,
  acceptInvitationWithNewAccount,
  assignPermissionSet,
  can,
  claimPendingInvitations,
  createPermissionSet,
  forTenant,
  inviteTeamMember,
  listTeam,
  loadTenantContext,
  previewInvitation,
  revokeInvitation,
} from "@/modules/access";
import { listAuditLogs } from "@/modules/audit";
import { hashToken } from "@/lib/crypto";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { createMembership } from "@/modules/tenancy";
import { invitationsTableForTests } from "../support/tables";
import { PASSWORD, makeTenant, makeUser, uniqueEmail, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;

beforeAll(async () => {
  harness.db();
  A = await makeTenant("inviter");
  B = await makeTenant("other");
}, 120_000);

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

const waiterInvite = (email: string, t: Tenant = A) => ({
  email,
  kind: "staff" as const,
  permissionSetId: t.sets["waiter"] as string,
  allBranches: false,
  branchIds: [t.branchId],
});

describe("sending", () => {
  it("emails a link, stores only a hash, and records the invitation", async () => {
    const email = uniqueEmail("newperson");
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const message = harness.mail.sent.find((m) => m.to === email);
    expect(message?.subject).toMatch(/invited you to Restaurant inviter/);
    expect(message?.text).toContain(`/accept/${sent.token}`);
    const rows = await withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
      tx.select().from(invitationsTableForTests),
    );
    const row = rows.find((r) => r.id === sent.invitationId);
    expect(row?.tokenHash).toBe(hashToken(sent.token));
    expect(JSON.stringify(row)).not.toContain(sent.token);
    expect(sent.expiresAt.getTime() - Date.now()).toBeGreaterThan(
      (INVITATION_TTL_HOURS - 1) * 3_600_000,
    );
  });

  it("replaces an older pending invitation to the same address", async () => {
    const email = uniqueEmail("twice");
    const first = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const second = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    await expectApp(previewInvitation(first.token), "not_found");
    await expect(previewInvitation(second.token)).resolves.toMatchObject({ email });
  });

  it("refuses staff who are not allowed, and non-Admins inviting Admins", async () => {
    await expectApp(
      inviteTeamMember(await A.cashierCtx(), waiterInvite(uniqueEmail("x"))),
      "forbidden",
    );
    const level = await createPermissionSet(A.ownerCtx, {
      name: "Invite only",
      permissions: ["staff.manage", "orders.confirm"],
      limits: {},
    });
    const lead = await makeUser("invitelead");
    await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
      createMembership(tx, { userId: lead.id, organizationId: A.orgId, kind: "staff" }),
    );
    await assignPermissionSet(A.ownerCtx, lead.id, {
      permissionSetId: level.id,
      allBranches: false,
      branchIds: [A.branchId],
    });
    const leadCtx = (await loadTenantContext({ userId: lead.id, orgId: A.orgId }))!;
    await expectApp(
      inviteTeamMember(leadCtx, { email: uniqueEmail("a"), kind: "admin" }),
      "forbidden",
    );
    await expectApp(
      inviteTeamMember(leadCtx, {
        ...waiterInvite(uniqueEmail("b")),
        permissionSetId: A.sets["cashier"] as string,
      }),
      "forbidden",
      /only give access that you hold/,
    );
    await expect(
      inviteTeamMember(leadCtx, { ...waiterInvite(uniqueEmail("c")), permissionSetId: level.id }),
    ).resolves.toBeDefined();
  });

  it("does not accept a set or outlet from another organisation", async () => {
    await expectApp(
      inviteTeamMember(A.ownerCtx, {
        ...waiterInvite(uniqueEmail("d")),
        permissionSetId: B.sets["waiter"] as string,
      }),
      "not_found",
    );
    await expectApp(
      inviteTeamMember(A.ownerCtx, { ...waiterInvite(uniqueEmail("e")), branchIds: [B.branchId] }),
      "not_found",
    );
  });

  it("refuses an address that is already on the team", async () => {
    await expectApp(
      inviteTeamMember(A.ownerCtx, waiterInvite(A.cashier.email)),
      "conflict",
      /already on your team/,
    );
  });

  it("can be cancelled by the organisation only", async () => {
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(uniqueEmail("cancel")));
    await expectApp(revokeInvitation(B.ownerCtx, sent.invitationId), "not_found");
    await revokeInvitation(A.ownerCtx, sent.invitationId);
    await expectApp(previewInvitation(sent.token), "not_found");
    await expectApp(
      acceptInvitationWithNewAccount(sent.token, { name: "X", password: PASSWORD }),
      "not_found",
    );
  });
});

describe("accepting", () => {
  it("shows the restaurant, the inviter and what the person can do", async () => {
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(uniqueEmail("preview")));
    const p = await previewInvitation(sent.token);
    expect(p.restaurant).toBe("Restaurant inviter");
    expect(p.inviter).toBe(A.owner.id ? "Test inviter-owner" : null);
    expect(p.accessLevel).toBe("Waiter");
    expect(p.can).toContain("Confirm or decline new orders");
  });

  it("creates a verified account and the assignment once, and fails the second time", async () => {
    const email = uniqueEmail("joiner");
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const joined = await acceptInvitationWithNewAccount(sent.token, {
      name: "New Joiner",
      password: PASSWORD,
    });
    expect(joined.organizationId).toBe(A.orgId);
    const ctx = await loadTenantContext({ userId: joined.userId, orgId: A.orgId });
    expect(ctx?.kind).toBe("staff");
    expect(can(ctx!, "orders.confirm", { branchId: A.branchId })).toBe(true);
    expect(can(ctx!, "orders.confirm", { branchId: A.secondBranchId })).toBe(false);
    await expectApp(acceptInvitation(sent.token, joined.userId), "not_found");
    await expectApp(
      acceptInvitationWithNewAccount(sent.token, { name: "Again", password: PASSWORD }),
      "not_found",
    );
    const audit = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 100, action: "invitation.accepted" }),
    );
    expect(audit.items.length).toBeGreaterThan(0);
  });

  it("lets only one of two simultaneous accepts succeed", async () => {
    const email = uniqueEmail("race");
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const a = await makeUserWithEmail(email);
    const results = await Promise.allSettled([
      acceptInvitation(sent.token, a.id),
      acceptInvitation(sent.token, a.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  }, 60_000);

  it("refuses a signed-in account whose email is not the invited one", async () => {
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(uniqueEmail("wrongperson")));
    const stranger = await makeUser("stranger");
    await expectApp(
      acceptInvitation(sent.token, stranger.id),
      "forbidden",
      /different email address/,
    );
  });

  it("refuses an expired invitation", async () => {
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(uniqueEmail("late")));
    await harness
      .db()
      .owner.db.update(invitationsTableForTests)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitationsTableForTests.id, sent.invitationId));
    await expectApp(previewInvitation(sent.token), "not_found", /expired or was already used/);
    await expectApp(
      acceptInvitationWithNewAccount(sent.token, { name: "Late", password: PASSWORD }),
      "not_found",
    );
    const team = await listTeam(A.ownerCtx);
    expect(team.invitations.find((i) => i.id === sent.invitationId)?.status).toBe("expired");
  });

  it("gives the same answer for an unknown token", async () => {
    await expectApp(previewInvitation("x".repeat(43)), "not_found", /expired or was already used/);
    await expectApp(previewInvitation("short"), "not_found");
  });

  it("does not let a token from one organisation reveal another", async () => {
    const sent = await inviteTeamMember(B.ownerCtx, waiterInvite(uniqueEmail("bravo"), B));
    const p = await previewInvitation(sent.token);
    expect(p.restaurant).toBe("Restaurant other");
    const team = await listTeam(A.ownerCtx);
    expect(team.invitations.some((i) => i.id === sent.invitationId)).toBe(false);
  });
});

describe("accepting by signing in", () => {
  const membershipOf = async (userId: string, tenant: Tenant) =>
    loadTenantContext({ userId, orgId: tenant.orgId });

  it("joins every restaurant that invited the verified address, without opening a link", async () => {
    const email = uniqueEmail("signin");
    const fromA = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const fromB = await inviteTeamMember(B.ownerCtx, waiterInvite(email, B));
    const person = await makeUserWithEmail(email);
    const result = await claimPendingInvitations({ id: person.id, email });
    expect(result.organizationIds.sort()).toEqual([A.orgId, B.orgId].sort());
    const ctx = await membershipOf(person.id, A);
    expect(ctx?.kind).toBe("staff");
    expect(can(ctx!, "orders.confirm", { branchId: A.branchId })).toBe(true);
    expect(can(ctx!, "orders.confirm", { branchId: A.secondBranchId })).toBe(false);
    expect(await membershipOf(person.id, B)).not.toBeNull();
    // The links are used up, and a second sign-in joins nothing more.
    await expectApp(previewInvitation(fromA.token), "not_found");
    await expectApp(previewInvitation(fromB.token), "not_found");
    await expect(claimPendingInvitations({ id: person.id, email })).resolves.toEqual({ organizationIds: [] });
    const audit = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 100, action: "invitation.accepted" }),
    );
    expect(JSON.stringify(audit.items)).toContain("email");
  }, 60_000);

  it("matches the address whatever its letter case", async () => {
    const email = uniqueEmail("casing");
    await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const person = await makeUserWithEmail(email);
    const result = await claimPendingInvitations({ id: person.id, email: email.toUpperCase() });
    expect(result.organizationIds).toEqual([A.orgId]);
  });

  it("gives nothing to someone else, or to an invitation that is cancelled or expired", async () => {
    const email = uniqueEmail("untouched");
    const sent = await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const stranger = await makeUser("not-invited");
    await expect(claimPendingInvitations(stranger)).resolves.toEqual({ organizationIds: [] });
    expect(await membershipOf(stranger.id, A)).toBeNull();
    await expect(previewInvitation(sent.token)).resolves.toMatchObject({ email });

    const cancelled = uniqueEmail("cancelled");
    const c = await inviteTeamMember(A.ownerCtx, waiterInvite(cancelled));
    await revokeInvitation(A.ownerCtx, c.invitationId);
    const late = uniqueEmail("late-signin");
    const l = await inviteTeamMember(A.ownerCtx, waiterInvite(late));
    await harness
      .db()
      .owner.db.update(invitationsTableForTests)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitationsTableForTests.id, l.invitationId));
    const cancelledUser = await makeUserWithEmail(cancelled);
    const lateUser = await makeUserWithEmail(late);
    await expect(
      claimPendingInvitations({ id: cancelledUser.id, email: cancelled }),
    ).resolves.toEqual({ organizationIds: [] });
    await expect(claimPendingInvitations({ id: lateUser.id, email: late })).resolves.toEqual({
      organizationIds: [],
    });
    expect(await membershipOf(cancelledUser.id, A)).toBeNull();
    expect(await membershipOf(lateUser.id, A)).toBeNull();
  });

  it("lets only one of two simultaneous sign-ins join", async () => {
    const email = uniqueEmail("signin-race");
    await inviteTeamMember(A.ownerCtx, waiterInvite(email));
    const person = await makeUserWithEmail(email);
    const me = { id: person.id, email };
    const results = await Promise.all([claimPendingInvitations(me), claimPendingInvitations(me)]);
    expect(results.flatMap((r) => r.organizationIds)).toEqual([A.orgId]);
  }, 60_000);
});

async function makeUserWithEmail(email: string) {
  const { createVerifiedAccount } = await import("@/modules/identity");
  return createVerifiedAccount({ name: "Race", email, password: PASSWORD });
}
