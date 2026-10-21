import { describe, expect, it } from "vitest";
import {
  ADMIN_ONLY_ACTIONS,
  PERMISSIONS,
  PERMISSION_IDS,
  isPermissionId,
  permissionsByArea,
  sanitizePermissions,
  summarisePermissions,
  withRequirements,
  withoutDependents,
  limitsSchema,
  type PermissionId,
} from "./catalog";
import { PERMISSION_TEMPLATES } from "./templates";
import {
  branchesWith,
  can,
  canAdminOnly,
  decide,
  holdsAll,
  homeRouteFor,
  navigationFor,
  reachableBranchIds,
  type AssignmentScope,
  type TenantContext,
} from "./evaluate";

function assignment(
  over: Omit<Partial<AssignmentScope>, "permissions"> & { permissions: PermissionId[] },
): AssignmentScope {
  return {
    assignmentId: "a1",
    permissionSetId: "s1",
    limits: {},
    allBranches: false,
    branchIds: ["b1"],
    stationIds: [],
    ...over,
    permissions: new Set(over.permissions),
  };
}

const staff = (assignments: AssignmentScope[]): TenantContext => ({
  userId: "u1",
  orgId: "o1",
  kind: "staff",
  isOwner: false,
  assignments,
});
const admin = (isOwner = false): TenantContext => ({
  userId: "u2",
  orgId: "o1",
  kind: "admin",
  isOwner,
  assignments: [],
});

describe("permission catalog", () => {
  it("has an entry for every area and valid requirements", () => {
    for (const id of PERMISSION_IDS) {
      const def = PERMISSIONS[id] as { requires?: readonly string[] };
      for (const req of def.requires ?? []) expect(isPermissionId(req)).toBe(true);
    }
  });
  it("never lists an admin-only action as an assignable permission", () => {
    for (const action of ADMIN_ONLY_ACTIONS) expect(isPermissionId(action)).toBe(false);
  });
  it("drops unknown ids and reports them", () => {
    const { known, unknown } = sanitizePermissions([
      "menu.view",
      "menu.view",
      "made.up",
      "permission_sets.manage",
    ]);
    expect(known).toEqual(["menu.view"]);
    expect(unknown).toEqual(["made.up", "permission_sets.manage"]);
  });
  it("turning manage on turns view on, and turning view off turns manage off", () => {
    expect(withRequirements(["menu.manage"]).sort()).toEqual(["menu.manage", "menu.view"]);
    expect(
      withoutDependents(["menu.view", "menu.manage", "menu.publish", "orders.view"], "menu.view"),
    ).toEqual(["orders.view"]);
  });
  it("hides inventory until the module is enabled", () => {
    const flat = (inv: boolean) =>
      permissionsByArea({ inventoryEnabled: inv }).flatMap((g) => g.permissions);
    expect(flat(false).some((p) => p.startsWith("inventory."))).toBe(false);
    expect(flat(true)).toContain("inventory.view");
  });
  it("accepts only known limits", () => {
    expect(limitsSchema.safeParse({ "discounts.apply": { maxPercent: 10 } }).success).toBe(true);
    expect(limitsSchema.safeParse({ "refunds.issue": { max: 1 } }).success).toBe(false);
    expect(limitsSchema.safeParse({ "discounts.apply": { maxPercent: 101 } }).success).toBe(false);
  });
  it("writes the live summary in plain sentences", () => {
    const s = summarisePermissions(["billing.view", "payments.record", "discounts.apply"], {
      "discounts.apply": { maxPercent: 10 },
    });
    expect(s.can).toContain("Give discounts up to 10%");
    expect(s.can).toContain("Record cash and manual payments");
    expect(s.cannot[0]).toMatch(/^Cannot issue refunds, void items and bills, give free items/);
  });
});

describe("templates", () => {
  it("only use catalog permissions and include what each needs", () => {
    for (const t of PERMISSION_TEMPLATES) {
      expect(t.permissions.every(isPermissionId)).toBe(true);
      expect(withRequirements(t.permissions).sort()).toEqual([...t.permissions].sort());
    }
  });
  it("includes the five starter templates", () => {
    expect(PERMISSION_TEMPLATES.map((t) => t.name)).toEqual([
      "Branch Manager",
      "Cashier",
      "Waiter",
      "Kitchen / Station",
      "Inventory Manager",
    ]);
  });
});

describe("can()", () => {
  it("lets Admins do everything in their organisation", () => {
    for (const p of PERMISSION_IDS) expect(can(admin(), p, { branchId: "any" })).toBe(true);
  });
  it("lets Staff do only what an assignment covering the outlet allows", () => {
    const ctx = staff([
      assignment({ permissions: ["orders.view", "orders.confirm"], branchIds: ["b1"] }),
    ]);
    expect(can(ctx, "orders.confirm", { branchId: "b1" })).toBe(true);
    expect(can(ctx, "orders.confirm", { branchId: "b2" })).toBe(false);
    expect(can(ctx, "refunds.issue", { branchId: "b1" })).toBe(false);
  });
  it("supports different sets at different outlets", () => {
    const ctx = staff([
      assignment({ assignmentId: "a1", permissions: ["orders.view"], branchIds: ["b1"] }),
      assignment({
        assignmentId: "a2",
        permissions: ["billing.view", "billing.manage"],
        branchIds: ["b2"],
      }),
    ]);
    expect(can(ctx, "billing.manage", { branchId: "b2" })).toBe(true);
    expect(can(ctx, "billing.manage", { branchId: "b1" })).toBe(false);
    expect(branchesWith(ctx, "billing.manage")).toEqual(["b2"]);
    expect(reachableBranchIds(ctx).toString()).toBe(["b1", "b2"].toString());
  });
  it("limits tickets to the assigned counters", () => {
    const ctx = staff([
      assignment({ permissions: ["tickets.view", "tickets.update"], stationIds: ["st1"] }),
    ]);
    expect(can(ctx, "tickets.update", { branchId: "b1", stationId: "st1" })).toBe(true);
    expect(can(ctx, "tickets.update", { branchId: "b1", stationId: "st2" })).toBe(false);
    expect(can(ctx, "tickets.update", { branchId: "b1" })).toBe(true);
  });
  it("returns the highest discount limit of the matching assignments", () => {
    const ctx = staff([
      assignment({
        assignmentId: "a1",
        permissions: ["discounts.apply"],
        limits: { "discounts.apply": { maxPercent: 5 } },
      }),
      assignment({
        assignmentId: "a2",
        permissions: ["discounts.apply"],
        limits: { "discounts.apply": { maxPercent: 15 } },
      }),
    ]);
    expect(
      decide(ctx, "discounts.apply", { branchId: "b1" }).limits["discounts.apply"]?.maxPercent,
    ).toBe(15);
  });
  it("fails closed for unknown permissions and an empty context", () => {
    expect(can(staff([]), "orders.view")).toBe(false);
    expect(can(staff([assignment({ permissions: ["orders.view"] })]), "nope" as PermissionId)).toBe(
      false,
    );
  });
  it("applies the no-escalation check", () => {
    const ctx = staff([assignment({ permissions: ["staff.view", "staff.manage", "orders.view"] })]);
    expect(holdsAll(ctx, ["orders.view"], { branchId: "b1" })).toBe(true);
    expect(holdsAll(ctx, ["orders.view", "refunds.issue"], { branchId: "b1" })).toBe(false);
  });
  it("restricts admin-only actions and owner-only actions", () => {
    expect(canAdminOnly(admin(), "permission_sets.manage")).toBe(true);
    expect(canAdminOnly(admin(false), "subscription.manage")).toBe(false);
    expect(canAdminOnly(admin(true), "subscription.manage")).toBe(true);
    expect(
      canAdminOnly(staff([assignment({ permissions: PERMISSION_IDS })]), "permission_sets.manage"),
    ).toBe(false);
  });
});

describe("home route and navigation", () => {
  it("sends a kitchen person to the kitchen and a cashier to billing", () => {
    expect(
      homeRouteFor(staff([assignment({ permissions: ["tickets.view", "tickets.update"] })])),
    ).toBe("/app/kitchen");
    expect(
      homeRouteFor(
        staff([assignment({ permissions: ["billing.view", "billing.manage", "payments.record"] })]),
      ),
    ).toBe("/app/billing");
    expect(
      homeRouteFor(staff([assignment({ permissions: ["orders.view", "orders.confirm"] })])),
    ).toBe("/app/orders");
    expect(homeRouteFor(admin())).toBe("/app/dashboard");
  });
  it("shows only items the person can use", () => {
    const keys = (ctx: TenantContext) => navigationFor(ctx).map((n) => n.key);
    expect(keys(staff([assignment({ permissions: ["tickets.view"] })]))).toEqual(["kitchen"]);
    expect(keys(staff([]))).toEqual([]);
    expect(keys(admin())).toContain("access");
    expect(keys(staff([assignment({ permissions: PERMISSION_IDS })]))).not.toContain("access");
  });
});
