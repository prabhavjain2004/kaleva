import {
  isAdminOnlyAction,
  isPermissionId,
  type AdminOnlyAction,
  type PermissionId,
  type PermissionLimits,
} from "./catalog";

/**
 * Permission evaluation (Tech_1.4.3). Pure functions over a loaded context, so they are fast to
 * test. The context itself is rebuilt from the database on every request: permission changes
 * apply immediately and are never cached across requests (PRD_1.4.8).
 */
export type AssignmentScope = {
  assignmentId: string;
  permissionSetId: string;
  permissions: ReadonlySet<PermissionId>;
  limits: PermissionLimits;
  allBranches: boolean;
  branchIds: readonly string[];
  /** Empty means every station the assignment's branches have. */
  stationIds: readonly string[];
};

export type TenantContext = {
  userId: string;
  orgId: string;
  kind: "admin" | "staff";
  isOwner: boolean;
  assignments: readonly AssignmentScope[];
  requestId?: string;
};

export type Resource = { branchId?: string; stationId?: string };

function covers(a: AssignmentScope, resource: Resource): boolean {
  if (resource.branchId && !a.allBranches && !a.branchIds.includes(resource.branchId)) return false;
  if (resource.stationId && a.stationIds.length > 0 && !a.stationIds.includes(resource.stationId))
    return false;
  return true;
}

export type Decision = { allowed: boolean; limits: PermissionLimits };

/**
 * Admins pass every permission inside their organisation. Staff pass when an assignment that
 * covers the resource's outlet (and counter, where relevant) holds the permission. The limits of
 * the most generous matching assignment are returned with the answer.
 */
export function decide(
  ctx: TenantContext,
  permission: PermissionId,
  resource: Resource = {},
): Decision {
  if (!isPermissionId(permission)) return { allowed: false, limits: {} };
  if (ctx.kind === "admin") return { allowed: true, limits: {} };
  let allowed = false;
  let limits: PermissionLimits = {};
  for (const a of ctx.assignments) {
    if (!a.permissions.has(permission) || !covers(a, resource)) continue;
    allowed = true;
    const max = a.limits["discounts.apply"]?.maxPercent ?? 0;
    const current = limits["discounts.apply"]?.maxPercent ?? 0;
    if (max > current) limits = { ...limits, "discounts.apply": { maxPercent: max } };
  }
  return { allowed, limits };
}

export function can(
  ctx: TenantContext,
  permission: PermissionId,
  resource: Resource = {},
): boolean {
  return decide(ctx, permission, resource).allowed;
}

export function canAny(
  ctx: TenantContext,
  permissions: readonly PermissionId[],
  resource: Resource = {},
): boolean {
  return permissions.some((p) => can(ctx, p, resource));
}

/** Admin-only actions pass only for Admins (and `ownership` ones only for the Owner). */
export function canAdminOnly(ctx: TenantContext, action: AdminOnlyAction): boolean {
  if (!isAdminOnlyAction(action) || ctx.kind !== "admin") return false;
  if (
    action === "subscription.manage" ||
    action === "organization.delete" ||
    action === "ownership.transfer"
  ) {
    return ctx.isOwner;
  }
  return true;
}

/** The outlets this person can reach. `"*"` means every outlet of the organisation. */
export function reachableBranchIds(ctx: TenantContext): "*" | string[] {
  if (ctx.kind === "admin") return "*";
  const ids = new Set<string>();
  for (const a of ctx.assignments) {
    if (a.allBranches) return "*";
    for (const b of a.branchIds) ids.add(b);
  }
  return [...ids];
}

/** Outlets where the person holds a permission. */
export function branchesWith(ctx: TenantContext, permission: PermissionId): "*" | string[] {
  if (ctx.kind === "admin") return "*";
  const ids = new Set<string>();
  for (const a of ctx.assignments) {
    if (!a.permissions.has(permission)) continue;
    if (a.allBranches) return "*";
    for (const b of a.branchIds) ids.add(b);
  }
  return [...ids];
}

/** True when everything in `wanted` is also held by the caller (the no-escalation rule, PRD_1.4.8). */
export function holdsAll(
  ctx: TenantContext,
  wanted: readonly PermissionId[],
  resource: Resource = {},
): boolean {
  return wanted.every((p) => can(ctx, p, resource));
}

/**
 * Screens that exist. Navigation and the home screen only point at these, so nobody is sent to a page
 * that has not been built. Each phase adds its routes here when they ship. The back office screens (stock,
 * purchases, expenses, guests) are built but switched off, so they are left out on purpose (braindump A97).
 */
export const SHIPPED_ROUTES: ReadonlySet<string> = new Set([
  "/app/dashboard",
  "/app/orders",
  "/app/counter",
  "/app/kitchen",
  "/app/team",
  "/app/access",
  "/app/activity",
  "/app/settings",
  "/app/tables",
  "/app/menu",
  "/app/billing",
  "/app/reports",
  "/app/business",
]);

/** The first screen after sign-in comes from the permissions the person holds (Tech_1.4.6, UX_1.2.2). */
export function homeRouteFor(
  ctx: TenantContext,
  shipped: ReadonlySet<string> = SHIPPED_ROUTES,
  options: { multiOutlet?: boolean } = {},
): string {
  const route = preferredHomeRoute(ctx, options.multiOutlet === true);
  return shipped.has(route) ? route : "/app/dashboard";
}

/**
 * Whether the person can see reports for more than one outlet. Only then is a screen across outlets worth opening
 * first (it would show a single row otherwise).
 */
export function seesSeveralOutlets(ctx: TenantContext, multiOutlet: boolean): boolean {
  if (!multiOutlet) return false;
  if (ctx.kind === "admin") return true;
  const reports = branchesWith(ctx, "reports.view");
  return reports === "*" || reports.length > 1;
}

function preferredHomeRoute(ctx: TenantContext, multiOutlet: boolean): string {
  // An Admin of a restaurant with several outlets starts from the whole business, not from one floor.
  if (ctx.kind === "admin") return multiOutlet ? "/app/business" : "/app/dashboard";
  if (
    canAny(ctx, ["tickets.update", "tickets.view"]) &&
    !canAny(ctx, ["orders.confirm", "billing.manage"])
  ) {
    return "/app/kitchen";
  }
  if (canAny(ctx, ["payments.record", "billing.manage"]) && !can(ctx, "orders.confirm"))
    return "/app/billing";
  if (can(ctx, "orders.confirm")) return "/app/orders";
  if (canAny(ctx, ["tickets.update", "tickets.view"])) return "/app/kitchen";
  // Someone who looks over several outlets and runs none of them (an owner or area manager).
  if (can(ctx, "reports.view") && seesSeveralOutlets(ctx, multiOutlet)) return "/app/business";
  if (canAny(ctx, ["reports.view", "settings.view", "menu.view", "tables.view"]))
    return "/app/dashboard";
  return "/app/dashboard";
}

/** Navigation items a person can use. Nobody sees an item that would only say "you cannot do this" (UX_1.2.2). */
export type NavItem = {
  key: string;
  label: string;
  href: string;
  group: "Today" | "Menu" | "Money" | "Setup" | "Team";
};

const NAV: Array<NavItem & { anyOf: PermissionId[]; admin?: boolean }> = [
  {
    key: "dashboard",
    label: "Overview",
    href: "/app/dashboard",
    group: "Today",
    anyOf: ["orders.view", "reports.view", "sessions.view"],
  },
  {
    key: "orders",
    label: "Orders",
    href: "/app/orders",
    group: "Today",
    anyOf: ["orders.view", "orders.confirm"],
  },
  {
    key: "counter",
    label: "Counter",
    href: "/app/counter",
    group: "Today",
    anyOf: ["orders.create", "tickets.update", "payments.record"],
  },
  {
    key: "kitchen",
    label: "Kitchen",
    href: "/app/kitchen",
    group: "Today",
    anyOf: ["tickets.view", "tickets.update"],
  },
  {
    key: "tables",
    label: "Tables",
    href: "/app/tables",
    group: "Today",
    anyOf: ["tables.view", "sessions.view"],
  },
  { key: "menu", label: "Menu", href: "/app/menu", group: "Menu", anyOf: ["menu.view"] },
  {
    key: "billing",
    label: "Billing",
    href: "/app/billing",
    group: "Money",
    anyOf: ["billing.view"],
  },
  {
    key: "business",
    label: "All outlets",
    href: "/app/business",
    group: "Money",
    anyOf: ["reports.view"],
  },
  {
    key: "reports",
    label: "Reports",
    href: "/app/reports",
    group: "Money",
    anyOf: ["reports.view"],
  },
  {
    key: "setup",
    label: "Settings",
    href: "/app/settings",
    group: "Setup",
    anyOf: ["settings.view"],
  },
  { key: "team", label: "Team", href: "/app/team", group: "Team", anyOf: ["staff.view"] },
  {
    key: "access",
    label: "Access levels",
    href: "/app/access",
    group: "Team",
    anyOf: [],
    admin: true,
  },
  {
    key: "activity",
    label: "Activity",
    href: "/app/activity",
    group: "Team",
    anyOf: [],
    admin: true,
  },
];

export function navigationFor(
  ctx: TenantContext,
  shipped: ReadonlySet<string> = SHIPPED_ROUTES,
): NavItem[] {
  return NAV.filter((item) => shipped.has(item.href))
    .filter((item) => (ctx.kind === "admin" ? true : !item.admin && canAny(ctx, item.anyOf)))
    .map(({ key, label, href, group }) => ({ key, label, href, group }));
}
