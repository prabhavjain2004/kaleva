import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  LAST_ADMIN_MESSAGE,
  SELF_EDIT_MESSAGE,
  assignPermissionSet,
  createPermissionSet,
  createSetFromTemplate,
  deactivateMember,
  deletePermissionSet,
  getPermissionSet,
  listPermissionSets,
  listTeam,
  loadTenantContext,
  reactivateMember,
  removeAssignment,
  setMemberKind,
  updateAssignment,
  updatePermissionSet,
  can,
  type TenantContext,
} from "@/modules/access";
import { listAuditLogs } from "@/modules/audit";
import { forTenant } from "@/modules/access";
import { listMyOrganizations, setActiveOrganization } from "@/modules/tenancy";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { organizationMemberships } from "@/modules/tenancy/schema";
import { expectRejection } from "../support/assertions";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;

beforeAll(async () => {
  harness.db();
  A = await makeTenant("acme");
  B = await makeTenant("globex");
}, 120_000);

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp | string) {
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

async function addStaff(
  t: Tenant,
  label: string,
  setKey: string,
  branchIds: string[] = [t.branchId],
) {
  const user = await makeUser(label);
  await withScope({ orgId: t.orgId, userId: t.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: user.id, organizationId: t.orgId, kind: "staff" }),
  );
  await assignPermissionSet(t.ownerCtx, user.id, {
    permissionSetId: t.sets[setKey] as string,
    allBranches: false,
    branchIds,
  });
  return user;
}

async function ctxOf(t: Tenant, userId: string): Promise<TenantContext> {
  const ctx = await loadTenantContext({ userId, orgId: t.orgId });
  if (!ctx) throw new Error("no context");
  return ctx;
}

describe("tenant context", () => {
  it("gives an Owner every permission and no assignments", async () => {
    expect(A.ownerCtx.kind).toBe("admin");
    expect(A.ownerCtx.isOwner).toBe(true);
    expect(can(A.ownerCtx, "refunds.issue", { branchId: A.branchId })).toBe(true);
  });
  it("builds a Cashier context from the assignment, limited to the outlet", async () => {
    const ctx = await A.cashierCtx();
    expect(ctx.kind).toBe("staff");
    expect(can(ctx, "payments.record", { branchId: A.branchId })).toBe(true);
    expect(can(ctx, "payments.record", { branchId: A.secondBranchId })).toBe(false);
    expect(can(ctx, "refunds.issue", { branchId: A.branchId })).toBe(false);
  });
  it("returns no context for a person who is not in the organisation", async () => {
    expect(await loadTenantContext({ userId: A.owner.id, orgId: B.orgId })).toBeNull();
  });
});

describe("organisations and switching", () => {
  it("lists only organisations the person belongs to", async () => {
    const mine = await listMyOrganizations(A.owner.id);
    expect(mine.map((m) => m.organizationId)).toEqual([A.orgId]);
  });
  it("refuses switching to an organisation the person is not a member of", async () => {
    await expectApp(
      setActiveOrganization("00000000-0000-7000-8000-000000000000", A.owner.id, B.orgId),
      "not_found",
    );
  });
});

describe("access levels", () => {
  it("lets an Admin build a set, and refuses staff", async () => {
    const created = await createPermissionSet(A.ownerCtx, {
      name: "Floor lead",
      description: "Runs the floor",
      permissions: ["orders.confirm", "tables.manage"],
      limits: {},
    });
    expect(created.permissions).toEqual(
      expect.arrayContaining(["orders.confirm", "orders.view", "tables.manage", "tables.view"]),
    );
    await expectApp(
      createPermissionSet(await A.cashierCtx(), { name: "Nope", permissions: [], limits: {} }),
      "forbidden",
    );
    await expectApp(
      listPermissionSets(await ctxOf(A, (await addStaff(A, "lister", "waiter")).id)),
      "forbidden",
    );
  });

  it("only accepts catalog permissions and never admin-only actions", async () => {
    await expectApp(
      createPermissionSet(A.ownerCtx, { name: "Bad", permissions: ["made.up"], limits: {} }),
      "validation_failed",
    );
    await expectApp(
      createPermissionSet(A.ownerCtx, {
        name: "Bad",
        permissions: ["permission_sets.manage"],
        limits: {},
      }),
      "validation_failed",
      /Admin-only/,
    );
  });

  it("validates limits and requires the permission they belong to", async () => {
    await expectApp(
      createPermissionSet(A.ownerCtx, {
        name: "Lim",
        permissions: ["discounts.apply"],
        limits: { "discounts.apply": { maxPercent: 500 } },
      }),
      "validation_failed",
    );
    await expectApp(
      createPermissionSet(A.ownerCtx, {
        name: "Lim2",
        permissions: ["orders.view"],
        limits: { "discounts.apply": { maxPercent: 10 } },
      }),
      "validation_failed",
    );
    const ok = await createPermissionSet(A.ownerCtx, {
      name: "Lim3",
      permissions: ["discounts.apply"],
      limits: { "discounts.apply": { maxPercent: 12 } },
    });
    expect(ok.limits["discounts.apply"]?.maxPercent).toBe(12);
  });

  it("refuses a duplicate name in the same organisation but allows it in another", async () => {
    await createPermissionSet(A.ownerCtx, { name: "Duplicate", permissions: [], limits: {} });
    await expectApp(
      createPermissionSet(A.ownerCtx, { name: "duplicate", permissions: [], limits: {} }),
      "conflict",
    );
    await expect(
      createPermissionSet(B.ownerCtx, { name: "Duplicate", permissions: [], limits: {} }),
    ).resolves.toBeDefined();
  });

  it("copies a template as an independent set", async () => {
    const copy = await createSetFromTemplate(A.ownerCtx, "waiter");
    expect(copy.name).toMatch(/^Waiter/);
    expect(copy.templateKey).toBe("waiter");
    await updatePermissionSet(A.ownerCtx, copy.id, {
      name: copy.name,
      description: "",
      permissions: ["orders.view"],
      limits: {},
    });
    const original = await getPermissionSet(A.ownerCtx, A.sets["waiter"] as string);
    expect(original.permissions.length).toBeGreaterThan(1);
  });

  it("applies a change to the next request without signing anyone out", async () => {
    const waiter = await addStaff(A, "applies", "waiter");
    expect(can(await ctxOf(A, waiter.id), "orders.confirm", { branchId: A.branchId })).toBe(true);
    const set = await getPermissionSet(A.ownerCtx, A.sets["waiter"] as string);
    await updatePermissionSet(A.ownerCtx, set.id, {
      name: set.name,
      description: set.description,
      permissions: set.permissions.filter((p) => p !== "orders.confirm"),
      limits: set.limits,
    });
    expect(can(await ctxOf(A, waiter.id), "orders.confirm", { branchId: A.branchId })).toBe(false);
    // Put it back for the other tests.
    await updatePermissionSet(A.ownerCtx, set.id, {
      name: set.name,
      description: set.description,
      permissions: set.permissions,
      limits: set.limits,
    });
  });

  it("refuses to delete a set people use, then allows it once they move", async () => {
    const set = await createPermissionSet(A.ownerCtx, {
      name: "Temp level",
      permissions: ["orders.view"],
      limits: {},
    });
    const person = await makeUser("temp");
    await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
      createMembership(tx, { userId: person.id, organizationId: A.orgId, kind: "staff" }),
    );
    const { assignmentId } = await assignPermissionSet(A.ownerCtx, person.id, {
      permissionSetId: set.id,
      allBranches: true,
    });
    await expectApp(
      deletePermissionSet(A.ownerCtx, set.id),
      "conflict",
      /1 person uses this access level\. Move them to another level first\./,
    );
    await removeAssignment(A.ownerCtx, assignmentId);
    await deletePermissionSet(A.ownerCtx, set.id);
    await expectApp(getPermissionSet(A.ownerCtx, set.id), "not_found");
  });

  it("writes audit rows for set changes", async () => {
    const page = await forTenant(A.ownerCtx, (tx) => listAuditLogs(tx, { limit: 100 }));
    const actions = new Set(page.items.map((i) => i.action));
    expect(actions).toEqual(
      expect.objectContaining(
        new Set([
          "permission_set.created",
          "permission_set.updated",
          "permission_set.deleted",
          "staff_assignment.created",
        ]),
      ),
    );
  });
});

describe("assignment guardrails", () => {
  it("does not let anyone change their own access", async () => {
    const level = await createPermissionSet(A.ownerCtx, {
      name: "Team lead",
      permissions: ["staff.manage", "orders.view"],
      limits: {},
    });
    const lead = await makeUser("manager");
    await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
      createMembership(tx, { userId: lead.id, organizationId: A.orgId, kind: "staff" }),
    );
    await assignPermissionSet(A.ownerCtx, lead.id, {
      permissionSetId: level.id,
      allBranches: true,
    });
    const ctx = await ctxOf(A, lead.id);
    await expectApp(
      assignPermissionSet(ctx, lead.id, { permissionSetId: level.id, allBranches: true }),
      "forbidden",
      SELF_EDIT_MESSAGE,
    );
    await expectApp(deactivateMember(ctx, lead.id), "forbidden");
  });

  it("does not accept a set or outlet from another organisation", async () => {
    const target = await addStaff(A, "target", "waiter");
    await expectApp(
      assignPermissionSet(A.ownerCtx, target.id, {
        permissionSetId: B.sets["cashier"] as string,
        allBranches: true,
      }),
      "not_found",
    );
    await expectApp(
      assignPermissionSet(A.ownerCtx, target.id, {
        permissionSetId: A.sets["cashier"] as string,
        allBranches: false,
        branchIds: [B.branchId],
      }),
      "not_found",
    );
    await expectApp(
      assignPermissionSet(A.ownerCtx, B.cashier.id, {
        permissionSetId: A.sets["cashier"] as string,
        allBranches: true,
      }),
      "not_found",
    );
  });

  it("does not let a person without staff.manage manage the team", async () => {
    await expectApp(
      assignPermissionSet(await A.cashierCtx(), A.owner.id, {
        permissionSetId: A.sets["cashier"] as string,
        allBranches: true,
      }),
      "forbidden",
    );
    await expectApp(
      listTeam(await ctxOf(A, (await addStaff(A, "kitchen", "kitchen_station")).id)),
      "forbidden",
    );
  });

  it("does not let someone give access they do not hold", async () => {
    // A manager (staff.manage is not part of the template, so build a level that has it).
    const lead = await createPermissionSet(A.ownerCtx, {
      name: "Shift lead",
      permissions: ["staff.manage", "orders.confirm"],
      limits: {},
    });
    const user = await makeUser("shiftlead");
    await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
      createMembership(tx, { userId: user.id, organizationId: A.orgId, kind: "staff" }),
    );
    await assignPermissionSet(A.ownerCtx, user.id, {
      permissionSetId: lead.id,
      allBranches: false,
      branchIds: [A.branchId],
    });
    const leadCtx = await ctxOf(A, user.id);
    const newbie = await addStaff(A, "newbie", "kitchen_station");
    // Cashier level includes billing, which the shift lead does not hold.
    await expectApp(
      assignPermissionSet(leadCtx, newbie.id, {
        permissionSetId: A.sets["cashier"] as string,
        allBranches: false,
        branchIds: [A.branchId],
      }),
      "forbidden",
      /only give access that you hold/,
    );
    // Outlets outside their own reach are refused as well.
    const waiter = await createPermissionSet(A.ownerCtx, {
      name: "Orders only",
      permissions: ["orders.confirm"],
      limits: {},
    });
    await expectApp(
      assignPermissionSet(leadCtx, newbie.id, {
        permissionSetId: waiter.id,
        allBranches: false,
        branchIds: [A.secondBranchId],
      }),
      "forbidden",
    );
    await expect(
      assignPermissionSet(leadCtx, newbie.id, {
        permissionSetId: waiter.id,
        allBranches: false,
        branchIds: [A.branchId],
      }),
    ).resolves.toBeDefined();
  });

  it("scopes updates and removal to the organisation", async () => {
    const t = await addStaff(A, "scoped", "waiter");
    const team = await listTeam(A.ownerCtx);
    const assignment = team.members.find((m) => m.userId === t.id)?.assignments[0];
    expect(assignment).toBeDefined();
    await expectApp(
      updateAssignment(B.ownerCtx, assignment?.id as string, {
        permissionSetId: B.sets["cashier"] as string,
        allBranches: true,
        branchIds: [],
        stationIds: [],
      }),
      "not_found",
    );
    await expectApp(removeAssignment(B.ownerCtx, assignment?.id as string), "not_found");
  });
});

describe("team lifecycle", () => {
  it("deactivates with immediate effect and can reactivate", async () => {
    const person = await addStaff(A, "leaver", "waiter");
    expect(await ctxOf(A, person.id)).toBeTruthy();
    await deactivateMember(A.ownerCtx, person.id, "left the restaurant");
    expect(await loadTenantContext({ userId: person.id, orgId: A.orgId })).toBeNull();
    await reactivateMember(A.ownerCtx, person.id);
    expect(await ctxOf(A, person.id)).toBeTruthy();
  });

  it("never lets the Owner be deactivated or demoted", async () => {
    await expectApp(
      deactivateMember(await adminCtx(A, "admin2"), A.owner.id),
      "forbidden",
      /Owner/,
    );
    await expectApp(setMemberKind(await adminCtx(A, "admin3"), A.owner.id, "staff"), "forbidden");
  });

  it("keeps at least one active Admin even under concurrent removals", async () => {
    // After an ownership transfer there is no flagged Owner: simulate that, then try to remove both Admins at once.
    const t = await makeTenant("lastadmin");
    const x = await makeUser("adminx");
    const y = await makeUser("adminy");
    await withScope({ orgId: t.orgId, userId: t.owner.id, branchIds: "*" }, async (tx) => {
      await createMembership(tx, { userId: x.id, organizationId: t.orgId, kind: "admin" });
      await createMembership(tx, { userId: y.id, organizationId: t.orgId, kind: "admin" });
      await tx
        .update(organizationMemberships)
        .set({ status: "inactive", isOwner: false })
        .where(
          and(
            eq(organizationMemberships.userId, t.owner.id),
            eq(organizationMemberships.organizationId, t.orgId),
          ),
        );
    });
    const cx = await ctxOf(t, x.id);
    const cy = await ctxOf(t, y.id);
    const results = await Promise.allSettled([
      deactivateMember(cx, y.id),
      deactivateMember(cy, x.id),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0]?.reason as AppError).message).toBe(LAST_ADMIN_MESSAGE);
  }, 60_000);

  it("promotes and demotes Admins, with audit", async () => {
    const person = await addStaff(A, "promoted", "cashier");
    await setMemberKind(A.ownerCtx, person.id, "admin");
    expect((await ctxOf(A, person.id)).kind).toBe("admin");
    await setMemberKind(A.ownerCtx, person.id, "staff");
    expect((await ctxOf(A, person.id)).kind).toBe("staff");
    const page = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 100, action: "membership.promoted" }),
    );
    expect(page.items.length).toBeGreaterThan(0);
  });

  it("lists the team with names, access levels and scope", async () => {
    const team = await listTeam(A.ownerCtx);
    const cashier = team.members.find((m) => m.userId === A.cashier.id);
    expect(cashier?.assignments[0]?.permissionSetName).toBe("Cashier");
    expect(cashier?.assignments[0]?.branchIds).toEqual([A.branchId]);
    expect(team.members.find((m) => m.userId === A.owner.id)?.isOwner).toBe(true);
  });

  it("does not show another organisation's team", async () => {
    const team = await listTeam(A.ownerCtx);
    expect(team.members.some((m) => m.userId === B.owner.id)).toBe(false);
  });
});

async function adminCtx(t: Tenant, label: string): Promise<TenantContext> {
  const user = await makeUser(label);
  await withScope({ orgId: t.orgId, userId: t.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: user.id, organizationId: t.orgId, kind: "admin" }),
  );
  return ctxOf(t, user.id);
}

describe("raw access still obeys row-level security", () => {
  it("cannot read another organisation's sets even with a forged id", async () => {
    await expectRejection(
      getPermissionSet(A.ownerCtx, B.sets["cashier"] as string),
      /find that access level/,
    );
  });
});
