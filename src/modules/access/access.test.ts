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
import { isStationOnly, sessionExpired, sessionLimits } from "./context";
import {
  SHIPPED_ROUTES,
  branchesWith,
  can,
  canAdminOnly,
  decide,
  holdsAll,
  homeRouteFor,
  navigationFor,
  navigationForMode,
  reachableBranchIds,
  seesSeveralOutlets,
  viewModeFor,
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
  it("includes the starter templates", () => {
    expect(PERMISSION_TEMPLATES.map((t) => t.name)).toEqual([
      "Branch Manager",
      "Cashier",
      "Waiter",
      "Kitchen / Station",
      "Area Manager",
      "Owner (view only)",
      "Inventory Manager",
    ]);
  });
  it("keeps the owner preset to looking: it can see reports and cannot confirm orders or use the kitchen", () => {
    const owner = PERMISSION_TEMPLATES.find((t) => t.key === "owner_view")!;
    const ctx = staff([assignment({ permissions: owner.permissions as PermissionId[] })]);
    expect(can(ctx, "reports.view", { branchId: "b1" })).toBe(true);
    for (const p of ["orders.confirm", "orders.create", "tickets.update", "tickets.view", "payments.record", "billing.manage"] as const) {
      expect(can(ctx, p, { branchId: "b1" }), p).toBe(false);
    }
  });
});

describe("placing orders for guests", () => {
  const templateCan = (key: string) => {
    const t = PERMISSION_TEMPLATES.find((x) => x.key === key)!;
    return staff([assignment({ permissions: t.permissions as PermissionId[] })]);
  };
  it("is allowed for managers, waiters and cashiers, and for Admins", () => {
    for (const key of ["branch_manager", "waiter", "cashier"]) {
      expect(can(templateCan(key), "orders.create", { branchId: "b1" })).toBe(true);
    }
    expect(can(admin(), "orders.create", { branchId: "b1" })).toBe(true);
  });
  it("is not allowed for kitchen staff, and not at an outlet they do not work in", () => {
    expect(can(templateCan("kitchen_station"), "orders.create", { branchId: "b1" })).toBe(false);
    expect(can(templateCan("waiter"), "orders.create", { branchId: "b2" })).toBe(false);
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

const EVERYTHING = new Set([
  "/app/business",
  "/app/dashboard",
  "/app/pos",
  "/app/orders",
  "/app/kitchen",
  "/app/tables",
  "/app/menu",
  "/app/billing",
  "/app/reports",
  "/app/settings",
  "/app/team",
  "/app/access",
  "/app/activity",
  "/app/inventory",
  "/app/purchases",
  "/app/expenses",
  "/app/guests",
]);

describe("home route and navigation", () => {
  it("sends a kitchen person to the kitchen and a cashier to billing", () => {
    const home = (c: TenantContext) => homeRouteFor(c, EVERYTHING);
    expect(home(staff([assignment({ permissions: ["tickets.view", "tickets.update"] })]))).toBe("/app/kitchen");
    expect(
      home(staff([assignment({ permissions: ["billing.view", "billing.manage", "payments.record"] })])),
    ).toBe("/app/billing");
    expect(home(staff([assignment({ permissions: ["orders.view", "orders.confirm"] })]))).toBe("/app/orders");
    expect(home(admin())).toBe("/app/dashboard");
  });
  it("starts a cashier who also takes orders at the POS, and shows it to anyone who can place orders", () => {
    const template = (key: string) => PERMISSION_TEMPLATES.find((t) => t.key === key)!.permissions as PermissionId[];
    const cashier = staff([assignment({ permissions: template("cashier") })]);
    const waiter = staff([assignment({ permissions: template("waiter") })]);
    const kitchen = staff([assignment({ permissions: template("kitchen_station") })]);
    expect(homeRouteFor(cashier, EVERYTHING)).toBe("/app/pos");
    // A waiter confirms orders, so the inbox stays their start; the POS is one tap away.
    expect(homeRouteFor(waiter, EVERYTHING)).toBe("/app/orders");
    const keys = (c: TenantContext) => navigationFor(c, EVERYTHING).map((i) => i.key);
    expect(keys(cashier)).toContain("pos");
    expect(keys(waiter)).toContain("pos");
    expect(keys(kitchen)).not.toContain("pos");
  });
  it("starts people who look over several outlets from the whole business, but only when there are several", () => {
    const several = { multiOutlet: true };
    const owner = PERMISSION_TEMPLATES.find((t) => t.key === "owner_view")!;
    const ownerAll = staff([assignment({ permissions: owner.permissions as PermissionId[], allBranches: true, branchIds: [] })]);
    const ownerOne = staff([assignment({ permissions: owner.permissions as PermissionId[] })]);
    const ownerTwo = staff([assignment({ permissions: owner.permissions as PermissionId[], branchIds: ["b1", "b2"] })]);
    expect(homeRouteFor(admin(), EVERYTHING, several)).toBe("/app/business");
    expect(homeRouteFor(admin(), EVERYTHING)).toBe("/app/dashboard");
    expect(homeRouteFor(ownerAll, EVERYTHING, several)).toBe("/app/business");
    expect(homeRouteFor(ownerTwo, EVERYTHING, several)).toBe("/app/business");
    expect(homeRouteFor(ownerAll, EVERYTHING)).toBe("/app/dashboard");
    expect(homeRouteFor(ownerOne, EVERYTHING, several)).toBe("/app/dashboard");
    // Someone who runs a floor still lands on their floor.
    const manager = staff([assignment({ permissions: ["orders.confirm", "reports.view"], allBranches: true, branchIds: [] })]);
    expect(homeRouteFor(manager, EVERYTHING, several)).toBe("/app/orders");
  });
  it("gives the stakeholder overview to Admins by default and to others only when their access level holds it", () => {
    const owner = PERMISSION_TEMPLATES.find((t) => t.key === "owner_view")!;
    const viewer = staff([assignment({ permissions: owner.permissions as PermissionId[], allBranches: true, branchIds: [] })]);
    // Reports alone is not the overview: the access level has to carry `business.view`.
    const reportsOnly = staff([assignment({ permissions: ["reports.view"], allBranches: true, branchIds: [] })]);
    const waiter = staff([assignment({ permissions: ["orders.view", "orders.confirm"], allBranches: true, branchIds: [] })]);
    expect(seesSeveralOutlets(admin(), true)).toBe(true);
    expect(seesSeveralOutlets(viewer, true)).toBe(true);
    expect(seesSeveralOutlets(reportsOnly, true)).toBe(false);
    expect(seesSeveralOutlets(waiter, true)).toBe(false);
    expect(seesSeveralOutlets(admin(), false)).toBe(false);
    // Admins start in the business view; everyone else keeps the floor screens until they switch.
    expect(viewModeFor(admin(), true)).toBe("business");
    expect(viewModeFor(viewer, true)).toBe("outlet");
    expect(viewModeFor(viewer, true, "business")).toBe("business");
    expect(viewModeFor(admin(), true, "outlet")).toBe("outlet");
    // A saved choice carries no authority.
    expect(viewModeFor(waiter, true, "business")).toBe("outlet");
    expect(viewModeFor(admin(), false, "business")).toBe("outlet");
    // The landing page follows the mode.
    expect(homeRouteFor(admin(), EVERYTHING, { multiOutlet: true, view: "outlet" })).toBe("/app/dashboard");
    expect(homeRouteFor(viewer, EVERYTHING, { multiOutlet: true, view: "outlet" })).toBe("/app/dashboard");
    expect(homeRouteFor(waiter, EVERYTHING, { multiOutlet: true, view: "business" })).toBe("/app/orders");
  });
  it("narrows the navigation in the business view to the overview, reports and setup screens", () => {
    const items = navigationFor(admin(), EVERYTHING);
    expect(navigationForMode(items, "outlet")).toEqual(items);
    const business = navigationForMode(items, "business");
    expect(business.map((n) => n.key)).toEqual(["business", "reports", "menu", "setup", "team", "access", "activity"]);
    expect(business.slice(0, 2).every((n) => n.group === "Overview")).toBe(true);
    expect(business.some((n) => ["orders", "kitchen", "tables", "billing", "dashboard"].includes(n.key))).toBe(false);
  });
  it("falls back to the overview while a screen has not shipped", () => {
    const kitchen = staff([assignment({ permissions: ["tickets.view", "tickets.update"] })]);
    expect(homeRouteFor(kitchen, new Set(["/app/dashboard"]))).toBe("/app/dashboard");
    expect(SHIPPED_ROUTES.has("/app/dashboard")).toBe(true);
  });
  it("shows only items the person can use, and only screens that exist", () => {
    const keys = (ctx: TenantContext) => navigationFor(ctx, EVERYTHING).map((n) => n.key);
    expect(keys(staff([assignment({ permissions: ["tickets.view"] })]))).toEqual(["kitchen"]);
    expect(keys(staff([]))).toEqual([]);
    expect(keys(admin())).toContain("access");
    expect(keys(staff([assignment({ permissions: PERMISSION_IDS })]))).not.toContain("access");
    expect(navigationFor(admin(), new Set(["/app/team"])).map((n) => n.key)).toEqual(["team"]);
  });
  it("shows Stock and Purchases only with the Inventory add-on, and Guests only with CRM, even to an Admin", () => {
    const everyone = staff([assignment({ permissions: PERMISSION_IDS })]);
    const back = (ctx: TenantContext, addons: string[]) =>
      navigationFor(ctx, EVERYTHING, new Set(addons))
        .filter((n) => n.group === "Back office")
        .map((n) => n.key);
    for (const ctx of [admin(), everyone]) {
      expect(back(ctx, [])).toEqual(["expenses"]);
      expect(back(ctx, ["inventory"])).toEqual(["inventory", "purchases", "expenses"]);
      expect(back(ctx, ["crm"])).toEqual(["expenses", "guests"]);
      expect(back(ctx, ["inventory", "crm"])).toEqual(["inventory", "purchases", "expenses", "guests"]);
    }
    // Having the add-on is not enough: the person still needs the permission.
    expect(back(staff([assignment({ permissions: ["tickets.view"] })]), ["inventory", "crm"])).toEqual([]);
    // With no add-on set given, none are running.
    expect(navigationFor(admin(), EVERYTHING).some((n) => n.key === "inventory" || n.key === "guests")).toBe(false);
  });
});

describe("session policy (Tech_1.1.3)", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 5, 1);
  const session = (createdDaysAgo: number, updatedDaysAgo: number) => ({
    createdAt: new Date(now - createdDaysAgo * DAY),
    updatedAt: new Date(now - updatedDaysAgo * DAY),
  });
  const cashier = staff([assignment({ permissions: ["billing.view", "payments.record"] })]);
  const kitchen = staff([assignment({ permissions: ["tickets.view", "tickets.update"] })]);

  it("recognises kitchen and counter devices", () => {
    expect(isStationOnly(kitchen)).toBe(true);
    expect(isStationOnly(cashier)).toBe(false);
    expect(isStationOnly(admin())).toBe(false);
    expect(isStationOnly(staff([]))).toBe(false);
  });
  it("ends an ordinary session after a week idle or a month in total", () => {
    expect(sessionExpired(session(5, 1), cashier, now)).toBe(false);
    expect(sessionExpired(session(10, 8), cashier, now)).toBe(true);
    expect(sessionExpired(session(31, 1), cashier, now)).toBe(true);
  });
  it("lets a kitchen device stay signed in much longer", () => {
    expect(sessionExpired(session(60, 20), kitchen, now)).toBe(false);
    expect(sessionExpired(session(95, 1), kitchen, now)).toBe(true);
    expect(sessionLimits(kitchen).idleMs).toBeGreaterThan(sessionLimits(cashier).idleMs);
  });
});
