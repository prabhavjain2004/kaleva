import { z } from "zod";

/**
 * The permission catalog (Tech_1.4.1, PRD_1.4.5). It is defined here, in code. Restaurants
 * cannot invent permissions: a permission set stores only ids from this list, and unknown ids
 * are ignored on read. Pure data and functions, so it is safe to import anywhere.
 */

export type PermissionArea =
  | "menu"
  | "tables"
  | "orders"
  | "tickets"
  | "service"
  | "billing"
  | "money"
  | "sessions"
  | "customers"
  | "reports"
  | "staff"
  | "settings"
  | "inventory"
  | "expenses";

export const AREA_LABELS: Record<PermissionArea, string> = {
  menu: "Menu",
  tables: "Tables and QR codes",
  orders: "Orders",
  tickets: "Kitchen tickets",
  service: "Service requests",
  billing: "Billing",
  money: "Sensitive money actions",
  sessions: "Tables in use",
  customers: "Guests",
  reports: "Reports",
  staff: "Team",
  settings: "Settings and public page",
  inventory: "Inventory",
  expenses: "Expenses",
};

/** Display order of the areas in the access-level editor. */
export const AREA_ORDER: PermissionArea[] = [
  "orders",
  "tickets",
  "service",
  "sessions",
  "billing",
  "money",
  "menu",
  "tables",
  "customers",
  "reports",
  "staff",
  "settings",
  "inventory",
  "expenses",
];

type PermissionDef = {
  area: PermissionArea;
  label: string;
  /** A short phrase for the live "what this person can do" summary. */
  summary: string;
  description: string;
  /** Granting this needs a deliberate choice, so it sits in a group with a warning (HLD_1.4.5). */
  sensitive?: boolean;
  /** Turning this on also turns on the listed permissions (view comes with manage). */
  requires?: readonly string[];
  /** Belongs to a module that arrives later (Phase 9). Hidden until the module is enabled. */
  module?: "inventory";
};

export const PERMISSIONS = {
  "menu.view": {
    area: "menu",
    label: "See the menu",
    summary: "See the menu",
    description: "Open the menu builder in read-only mode.",
  },
  "menu.manage": {
    area: "menu",
    label: "Edit the menu",
    summary: "Add and change dishes, prices and extras",
    description: "Create and edit categories, items, variants and extras.",
    requires: ["menu.view"],
  },
  "menu.publish": {
    area: "menu",
    label: "Publish the menu",
    summary: "Publish menu changes to guests",
    description: "Make drafts visible to guests.",
    requires: ["menu.view"],
  },
  "menu.availability": {
    area: "menu",
    label: "Mark items sold out",
    summary: "Mark dishes sold out or available",
    description: "Switch availability for the outlets they work in.",
    requires: ["menu.view"],
  },

  "tables.view": {
    area: "tables",
    label: "See tables",
    summary: "See tables and areas",
    description: "Open the tables list and QR codes in read-only mode.",
  },
  "tables.manage": {
    area: "tables",
    label: "Manage tables",
    summary: "Add, rename and remove tables",
    description: "Create tables and areas, and edit them.",
    requires: ["tables.view"],
  },
  "qr.manage": {
    area: "tables",
    label: "Manage QR codes",
    summary: "Print, replace and switch off QR codes",
    description: "Download, print, replace and switch off table QR codes.",
    requires: ["tables.view"],
  },
  "reservations.view": {
    area: "tables",
    label: "See reservations",
    summary: "See bookings and the waitlist",
    description: "See today's bookings and the waitlist at the outlets they work in. Phone numbers stay masked.",
    requires: ["tables.view"],
  },
  "reservations.manage": {
    area: "tables",
    label: "Manage reservations",
    summary: "Take bookings and run the waitlist",
    description: "Add, change and cancel bookings, mark arrival or no-show, run the waitlist and seat guests.",
    requires: ["reservations.view"],
  },

  "orders.view": {
    area: "orders",
    label: "See orders",
    summary: "See orders",
    description: "See orders and what is on them.",
  },
  "orders.create": {
    area: "orders",
    label: "Place orders for guests",
    summary: "Place orders for guests",
    description: "Create an order on behalf of a table.",
    requires: ["orders.view"],
  },
  "orders.confirm": {
    area: "orders",
    label: "Confirm orders",
    summary: "Confirm or decline new orders",
    description: "Approve, edit or decline orders that wait for the restaurant.",
    requires: ["orders.view"],
  },
  "orders.cancel": {
    area: "orders",
    label: "Cancel orders",
    summary: "Cancel orders before the kitchen starts",
    description: "Cancel an order until preparation starts.",
    requires: ["orders.view"],
  },

  "tickets.view": {
    area: "tickets",
    label: "See kitchen tickets",
    summary: "See kitchen tickets",
    description: "See tickets for the counters they are assigned to.",
  },
  "tickets.update": {
    area: "tickets",
    label: "Update kitchen tickets",
    summary: "Move tickets through preparation",
    description: "Start, finish and serve tickets.",
    requires: ["tickets.view"],
  },
  "tickets.reassign": {
    area: "tickets",
    label: "Move tickets between counters",
    summary: "Move items to another kitchen counter",
    description: "Reassign a ticket or an item to another counter.",
    requires: ["tickets.view"],
  },

  "service.requests.view": {
    area: "service",
    label: "See service requests",
    summary: "See waiter calls and bill requests",
    description: "See calls for the waiter and requests for the bill.",
  },
  "service.requests.respond": {
    area: "service",
    label: "Respond to service requests",
    summary: "Answer waiter calls and bill requests",
    description: "Acknowledge and complete service requests.",
    requires: ["service.requests.view"],
  },

  "sessions.view": {
    area: "sessions",
    label: "See tables in use",
    summary: "See which tables are in use",
    description: "See open tables and what each has ordered.",
  },
  "sessions.unlock_ordering": {
    area: "sessions",
    label: "Allow more orders after the bill is asked for",
    summary: "Let a table order again after asking for the bill",
    description: "Reopen ordering for a table that asked for the bill.",
    requires: ["sessions.view"],
  },
  "sessions.close": {
    area: "sessions",
    label: "Close tables",
    summary: "Close a table without full payment",
    description: "Close a table by hand with a reason.",
    sensitive: true,
    requires: ["sessions.view"],
  },
  "sessions.transfer": {
    area: "sessions",
    label: "Move guests to another table",
    summary: "Move a table's orders to another table",
    description: "Transfer a table in use to a free table.",
    sensitive: true,
    requires: ["sessions.view"],
  },

  "billing.view": {
    area: "billing",
    label: "See bills",
    summary: "See bills",
    description: "See bills and payments.",
  },
  "billing.manage": {
    area: "billing",
    label: "Manage bills",
    summary: "Prepare bills and print receipts",
    description: "Prepare bills, split them and print receipts.",
    requires: ["billing.view"],
  },
  "payments.record": {
    area: "billing",
    label: "Record payments",
    summary: "Record cash and manual payments",
    description: "Record cash, UPI and card payments.",
    requires: ["billing.view"],
  },

  "discounts.apply": {
    area: "money",
    label: "Give discounts",
    summary: "Give discounts",
    description: "Apply discounts up to a maximum percentage.",
    sensitive: true,
    requires: ["billing.view"],
  },
  "refunds.issue": {
    area: "money",
    label: "Issue refunds",
    summary: "Issue refunds",
    description: "Refund a paid bill.",
    sensitive: true,
    requires: ["billing.view"],
  },
  "voids.issue": {
    area: "money",
    label: "Void items and bills",
    summary: "Void items and bills",
    description: "Remove an item or a bill with a reason.",
    sensitive: true,
    requires: ["billing.view"],
  },
  "comps.issue": {
    area: "money",
    label: "Give free items",
    summary: "Give free items",
    description: "Mark an item as complimentary.",
    sensitive: true,
    requires: ["billing.view"],
  },

  "customers.view": {
    area: "customers",
    label: "See guests",
    summary: "See guest names",
    description: "See guest names and masked phone numbers.",
  },
  "customers.view_full_phone": {
    area: "customers",
    label: "See full phone numbers",
    summary: "See full guest phone numbers",
    description: "See the whole phone number of a guest.",
    sensitive: true,
    requires: ["customers.view"],
  },
  "customers.manage": {
    area: "customers",
    label: "Manage guests",
    summary: "Edit guest details",
    description: "Edit guest records.",
    requires: ["customers.view"],
  },
  "customers.view_history": {
    area: "customers",
    label: "See guest history",
    summary: "See how often a guest visited and their points history",
    description: "See a guest's visit count, last visit and loyalty points history.",
    requires: ["customers.view"],
  },
  "customers.view_spend": {
    area: "customers",
    label: "See what guests spend",
    summary: "See how much guests spend",
    description: "See a guest's total spending and the average spend across guests.",
    sensitive: true,
    requires: ["customers.view"],
  },
  "customers.view_feedback": {
    area: "customers",
    label: "See guest feedback",
    summary: "Read guest ratings and comments",
    description: "See the ratings and comments guests left.",
    requires: ["customers.view"],
  },
  "customers.marketing": {
    area: "customers",
    label: "Manage marketing choices",
    summary: "See and change who agreed to marketing messages",
    description: "See which guests agreed to promotional messages and record or take back that agreement.",
    sensitive: true,
    requires: ["customers.view"],
  },
  "customers.export": {
    area: "customers",
    label: "Export the guest list",
    summary: "Download the guest list",
    description: "Download guest names and contact details. Every export is recorded.",
    sensitive: true,
    requires: ["customers.view"],
  },

  "reports.view": {
    area: "reports",
    label: "See reports",
    summary: "See reports",
    description: "Open reports for the outlets they work in.",
  },
  "reports.export": {
    area: "reports",
    label: "Export reports",
    summary: "Export reports to a file",
    description: "Download report data.",
    sensitive: true,
    requires: ["reports.view"],
  },

  "business.view": {
    area: "reports",
    label: "See the stakeholder overview",
    summary: "See the stakeholder overview across outlets",
    description:
      "Open the business-wide overview with charts for every outlet they can see reports for. View only: dashboards are changed by Admins.",
    requires: ["reports.view"],
  },

  "staff.view": {
    area: "staff",
    label: "See the team",
    summary: "See the team",
    description: "See team members and their access levels.",
  },
  "staff.manage": {
    area: "staff",
    label: "Manage the team",
    summary: "Invite and manage team members",
    description:
      "Invite people and change who works where. They cannot give more access than they hold.",
    sensitive: true,
    requires: ["staff.view"],
  },

  "settings.view": {
    area: "settings",
    label: "See settings",
    summary: "See settings",
    description: "Open settings in read-only mode.",
  },
  "settings.manage": {
    area: "settings",
    label: "Change settings",
    summary: "Change settings and the public page",
    description: "Edit hours, the public page and the other settings that are not Admin-only.",
    requires: ["settings.view"],
  },
  "settings.hours": {
    area: "settings",
    label: "Change opening hours",
    summary: "Set special hours and open the outlet",
    description:
      "Add hours for one date, such as a festive night, and use the Open now switch. It does not open the rest of Settings.",
    requires: ["settings.view"],
  },

  "inventory.view": {
    area: "inventory",
    label: "See stock",
    summary: "See stock",
    description: "See stock levels.",
    module: "inventory",
  },
  "inventory.manage": {
    area: "inventory",
    label: "Manage stock",
    summary: "Change stock",
    description: "Count, adjust and write off stock.",
    module: "inventory",
    requires: ["inventory.view"],
  },
  "expenses.view": {
    area: "expenses",
    label: "See expenses",
    summary: "See expenses",
    description: "See the expenses of the outlets they work in. Expenses are never part of sales.",
  },
  "expenses.manage": {
    area: "expenses",
    label: "Record expenses",
    summary: "Record and change expenses",
    description: "Add expenses, attach receipts and mark them paid.",
    requires: ["expenses.view"],
  },
  "expenses.approve": {
    area: "expenses",
    label: "Approve expenses",
    summary: "Approve large expenses",
    description: "Decide expenses above the limit. Nobody approves their own.",
    sensitive: true,
    requires: ["expenses.view"],
  },
  "purchases.manage": {
    area: "inventory",
    label: "Manage purchases",
    summary: "Manage purchases and suppliers",
    description: "Create purchase orders and receive stock.",
    module: "inventory",
    requires: ["inventory.view"],
  },
} as const satisfies Record<string, PermissionDef>;

export type PermissionId = keyof typeof PERMISSIONS;
export const PERMISSION_IDS = Object.keys(PERMISSIONS) as PermissionId[];

/**
 * Actions that only an Admin can do. They are not in the catalog and cannot be placed in a
 * permission set (PRD_1.4.5, HLD_1.4.4).
 */
export const ADMIN_ONLY_ACTIONS = [
  "permission_sets.manage",
  "subscription.manage",
  "settings.ordering",
  "settings.tax",
  "organization.delete",
  "audit.view",
  "ownership.transfer",
  "dashboards.manage",
] as const;
export type AdminOnlyAction = (typeof ADMIN_ONLY_ACTIONS)[number];

export function isPermissionId(value: string): value is PermissionId {
  return Object.hasOwn(PERMISSIONS, value);
}

export function isAdminOnlyAction(value: string): value is AdminOnlyAction {
  return (ADMIN_ONLY_ACTIONS as readonly string[]).includes(value);
}

export function isSensitive(id: PermissionId): boolean {
  return "sensitive" in PERMISSIONS[id] && PERMISSIONS[id].sensitive === true;
}

/** Keeps only catalog permissions, drops duplicates, and returns what was unknown (to be logged). */
export function sanitizePermissions(ids: readonly string[]): {
  known: PermissionId[];
  unknown: string[];
} {
  const known = new Set<PermissionId>();
  const unknown: string[] = [];
  for (const id of ids) {
    if (isPermissionId(id)) known.add(id);
    else unknown.push(id);
  }
  return { known: [...known], unknown };
}

/** Adds the permissions each chosen permission needs (manage brings view). */
export function withRequirements(ids: readonly PermissionId[]): PermissionId[] {
  const out = new Set<PermissionId>(ids);
  const queue = [...ids];
  while (queue.length > 0) {
    const next = queue.pop();
    if (!next) break;
    const def = PERMISSIONS[next] as PermissionDef;
    for (const req of def.requires ?? []) {
      if (isPermissionId(req) && !out.has(req)) {
        out.add(req);
        queue.push(req);
      }
    }
  }
  return [...out];
}

/** Removes the permissions that depend on the ones taken away (turning view off turns manage off). */
export function withoutDependents(
  ids: readonly PermissionId[],
  removed: PermissionId,
): PermissionId[] {
  const out = new Set<PermissionId>(ids);
  out.delete(removed);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of [...out]) {
      const def = PERMISSIONS[id] as PermissionDef;
      if ((def.requires ?? []).some((r) => !out.has(r as PermissionId))) {
        out.delete(id);
        changed = true;
      }
    }
  }
  return [...out];
}

export function permissionsByArea(options: { inventoryEnabled?: boolean } = {}) {
  const groups = new Map<PermissionArea, PermissionId[]>();
  for (const id of PERMISSION_IDS) {
    const def = PERMISSIONS[id] as PermissionDef;
    if (def.module === "inventory" && !options.inventoryEnabled) continue;
    const list = groups.get(def.area) ?? [];
    list.push(id);
    groups.set(def.area, list);
  }
  return AREA_ORDER.filter((a) => groups.has(a)).map((area) => ({
    area,
    label: AREA_LABELS[area],
    permissions: groups.get(area) ?? [],
  }));
}

/** Limits a set can carry. Only these keys are accepted (Tech_1.4.1). */
export const limitsSchema = z
  .object({
    "discounts.apply": z.object({ maxPercent: z.number().int().min(1).max(100) }).optional(),
  })
  .strict();
export type PermissionLimits = z.infer<typeof limitsSchema>;

/** Plain sentences for the live summary in the editor (UX_1.4.2). */
export function summarisePermissions(
  ids: readonly PermissionId[],
  limits: PermissionLimits = {},
): {
  can: string[];
  cannot: string[];
} {
  const has = new Set(ids);
  const can: string[] = [];
  for (const id of PERMISSION_IDS) {
    if (!has.has(id)) continue;
    const def = PERMISSIONS[id] as PermissionDef;
    // A manage permission already says more than its view pair, so skip the view sentence.
    if (id.endsWith(".view") && has.has(id.replace(/\.view$/, ".manage") as PermissionId)) continue;
    if (id === "discounts.apply") {
      const max = limits["discounts.apply"]?.maxPercent;
      can.push(max ? `Give discounts up to ${max}%` : def.summary);
    } else {
      can.push(def.summary);
    }
  }
  const cannot: string[] = [];
  const sensitive = PERMISSION_IDS.filter(
    (id) => isSensitive(id) && (PERMISSIONS[id] as PermissionDef).module !== "inventory",
  );
  const missing = sensitive
    .filter((id) => !has.has(id))
    .sort(
      (a, b) =>
        Number((PERMISSIONS[b] as PermissionDef).area === "money") -
        Number((PERMISSIONS[a] as PermissionDef).area === "money"),
    );
  if (missing.length > 0) {
    cannot.push(
      `Cannot ${missing
        .slice(0, 4)
        .map((id) => (PERMISSIONS[id] as PermissionDef).label.toLowerCase())
        .join(", ")}${missing.length > 4 ? " or other sensitive actions" : ""}`,
    );
  }
  return { can, cannot };
}
