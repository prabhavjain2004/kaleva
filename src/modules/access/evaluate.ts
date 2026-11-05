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
 * that has not been built. Each phase adds its routes here when they ship. Stock and Purchases also need the
 * Inventory add-on, and Guests needs CRM, so the menu shows them only to restaurants that have them (braindump A162).
 */
export const SHIPPED_ROUTES: ReadonlySet<string> = new Set([
  "/app/dashboard",
  "/app/pos",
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
  "/app/plan",
  "/app/reports",
  "/app/business",
  "/app/inventory",
  "/app/purchases",
  "/app/expenses",
  "/app/guests",
]);

/** The first screen after sign-in comes from the permissions the person holds (Tech_1.4.6, UX_1.2.2). */
export function homeRouteFor(
  ctx: TenantContext,
  shipped: ReadonlySet<string> = SHIPPED_ROUTES,
  options: { multiOutlet?: boolean; view?: string | null } = {},
): string {
  const route = preferredHomeRoute(ctx, options.multiOutlet === true, options.view ?? null);
  return shipped.has(route) ? route : "/app/dashboard";
}

/**
 * Whether the person has the stakeholder overview across outlets: Admins always, everyone else when their access level holds
 * `business.view` for more than one outlet. Only then is a screen across outlets worth opening (it would show a single row
 * otherwise).
 */
export function seesSeveralOutlets(ctx: TenantContext, multiOutlet: boolean): boolean {
  if (!multiOutlet) return false;
  if (ctx.kind === "admin") return true;
  const overview = branchesWith(ctx, "business.view");
  return overview === "*" || overview.length > 1;
}

/** Which half of the app a screen shows: the whole business (charts, no floor work) or one outlet's floor. */
export type ViewMode = "business" | "outlet";

/**
 * The mode a person is in. The choice is a convenience (a cookie) and is checked here on every use, so it carries no
 * authority: nobody without the overview can land in business mode. Admins start in the business view; everyone else keeps
 * the screens they had until they switch it on themselves.
 */
export function viewModeFor(ctx: TenantContext, multiOutlet: boolean, preferred?: string | null): ViewMode {
  if (!seesSeveralOutlets(ctx, multiOutlet)) return "outlet";
  if (preferred === "business" || preferred === "outlet") return preferred;
  return ctx.kind === "admin" ? "business" : "outlet";
}

function preferredHomeRoute(ctx: TenantContext, multiOutlet: boolean, view: string | null): string {
  const mode = viewModeFor(ctx, multiOutlet, view);
  // An Admin of a restaurant with several outlets starts from the whole business, not from one floor.
  if (ctx.kind === "admin") return mode === "business" ? "/app/business" : "/app/dashboard";
  // Someone who chose the stakeholder view in Settings starts there.
  if (mode === "business" && view === "business") return "/app/business";
  if (
    canAny(ctx, ["tickets.update", "tickets.view"]) &&
    !canAny(ctx, ["orders.confirm", "billing.manage"])
  ) {
    return "/app/kitchen";
  }
  // A cashier who also takes orders works from the POS; one who only takes money starts at the bill desk.
  if (canAny(ctx, ["payments.record", "billing.manage"]) && !can(ctx, "orders.confirm")) {
    return can(ctx, "orders.create") ? "/app/pos" : "/app/billing";
  }
  if (can(ctx, "orders.confirm")) return "/app/orders";
  if (canAny(ctx, ["tickets.update", "tickets.view"])) return "/app/kitchen";
  // Someone who looks over several outlets and runs none of them (an owner or area manager).
  if (view !== "outlet" && can(ctx, "business.view") && seesSeveralOutlets(ctx, multiOutlet)) return "/app/business";
  if (canAny(ctx, ["reports.view", "settings.view", "menu.view", "tables.view"]))
    return "/app/dashboard";
  return "/app/dashboard";
}

/** Navigation items a person can use. Nobody sees an item that would only say "you cannot do this" (UX_1.2.2). */
export type NavItem = {
  key: string;
  label: string;
  href: string;
  group: "Overview" | "Today" | "Menu" | "Money" | "Back office" | "Setup" | "Team";
};

/** An add-on a menu item belongs to. The item shows only when the restaurant has that add-on running. */
export type AddonKey = "inventory" | "crm";

const NAV: Array<NavItem & { anyOf: PermissionId[]; admin?: boolean; addon?: AddonKey }> = [
  {
    key: "dashboard",
    label: "Overview",
    href: "/app/dashboard",
    group: "Today",
    anyOf: ["orders.view", "reports.view", "sessions.view"],
  },
  {
    key: "pos",
    label: "POS",
    href: "/app/pos",
    group: "Today",
    anyOf: ["orders.create"],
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
    key: "plan",
    label: "Your plan",
    href: "/app/plan",
    group: "Money",
    anyOf: [],
    admin: true,
  },
  {
    key: "business",
    label: "Stakeholder overview",
    href: "/app/business",
    group: "Money",
    anyOf: ["business.view"],
  },
  {
    key: "reports",
    label: "Reports",
    href: "/app/reports",
    group: "Money",
    anyOf: ["reports.view"],
  },
  {
    key: "inventory",
    label: "Stock",
    href: "/app/inventory",
    group: "Back office",
    anyOf: ["inventory.view"],
    addon: "inventory",
  },
  {
    key: "purchases",
    label: "Purchases",
    href: "/app/purchases",
    group: "Back office",
    anyOf: ["purchases.manage"],
    addon: "inventory",
  },
  {
    key: "expenses",
    label: "Expenses",
    href: "/app/expenses",
    group: "Back office",
    anyOf: ["expenses.view"],
  },
  {
    key: "guests",
    label: "Guests",
    href: "/app/guests",
    group: "Back office",
    anyOf: ["customers.view"],
    addon: "crm",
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

/** In the business view the floor screens step aside: the person looks over the business, they do not run an outlet. */
const BUSINESS_MODE_KEYS: ReadonlySet<string> = new Set([
  "business",
  "plan",
  "reports",
  "menu",
  "setup",
  "team",
  "access",
  "activity",
]);

/** Narrows the navigation to the mode the person is in. Outlet mode is the full list. */
export function navigationForMode(items: NavItem[], mode: ViewMode): NavItem[] {
  if (mode === "outlet") return items;
  return items
    .filter((i) => BUSINESS_MODE_KEYS.has(i.key))
    .map((i) => (i.key === "business" || i.key === "reports" ? { ...i, group: "Overview" as const } : i))
    .sort((a, b) => Number(b.group === "Overview") - Number(a.group === "Overview"));
}

/**
 * `addons` is the set of add-ons the restaurant is running. An item that belongs to an add-on is left out unless the
 * restaurant has it, for Admins too, so nobody sees a module that has not been paid for. With no set, none are running.
 */
export function navigationFor(
  ctx: TenantContext,
  shipped: ReadonlySet<string> = SHIPPED_ROUTES,
  addons: ReadonlySet<string> = new Set(),
): NavItem[] {
  return NAV.filter((item) => shipped.has(item.href))
    .filter((item) => !item.addon || addons.has(item.addon))
    .filter((item) => (ctx.kind === "admin" ? true : !item.admin && canAny(ctx, item.anyOf)))
    .map(({ key, label, href, group }) => ({ key, label, href, group }));
}
