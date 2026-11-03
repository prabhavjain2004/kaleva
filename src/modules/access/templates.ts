import {
  limitsSchema,
  withRequirements,
  type PermissionId,
  type PermissionLimits,
} from "./catalog";

/**
 * Starter templates (Tech_1.4.4, PRD_1.4.6). They are copied into an organisation's own
 * permission sets when it is created and are never live links, so a later catalog change
 * never alters a restaurant's access silently.
 */
export type PermissionTemplate = {
  key: string;
  name: string;
  description: string;
  permissions: PermissionId[];
  limits: PermissionLimits;
  /** Hidden until the inventory module is enabled. */
  module?: "inventory";
};

function template(
  t: Omit<PermissionTemplate, "permissions"> & { permissions: PermissionId[] },
): PermissionTemplate {
  return {
    ...t,
    permissions: withRequirements(t.permissions),
    limits: limitsSchema.parse(t.limits),
  };
}

export const PERMISSION_TEMPLATES: PermissionTemplate[] = [
  template({
    key: "branch_manager",
    name: "Branch Manager",
    description: "Runs an outlet day to day: orders, kitchen, tables, bills and reports.",
    permissions: [
      "menu.manage",
      "menu.publish",
      "menu.availability",
      "tables.manage",
      "qr.manage",
      "reservations.manage",
      "orders.create",
      "orders.confirm",
      "orders.cancel",
      "tickets.update",
      "tickets.reassign",
      "service.requests.respond",
      "sessions.unlock_ordering",
      "sessions.close",
      "sessions.transfer",
      "billing.manage",
      "payments.record",
      "discounts.apply",
      "comps.issue",
      "voids.issue",
      "customers.view",
      "customers.view_history",
      "customers.view_spend",
      "customers.view_feedback",
      "reports.view",
      "reports.export",
      "staff.view",
      "settings.view",
      "settings.hours",
    ],
    limits: { "discounts.apply": { maxPercent: 20 } },
  }),
  template({
    key: "cashier",
    name: "Cashier",
    description: "Handles bills and payments at the counter, and can place orders for guests.",
    permissions: [
      "billing.manage",
      "payments.record",
      "discounts.apply",
      "orders.view",
      "orders.create",
      "sessions.view",
      "sessions.close",
      "service.requests.view",
      "tables.view",
    ],
    limits: { "discounts.apply": { maxPercent: 10 } },
  }),
  template({
    key: "waiter",
    name: "Waiter",
    description: "Takes care of tables: confirms orders, answers calls, and moves or closes a table.",
    permissions: [
      "orders.create",
      "orders.confirm",
      "orders.cancel",
      "tickets.view",
      "service.requests.respond",
      "sessions.view",
      "sessions.unlock_ordering",
      "sessions.transfer",
      "sessions.close",
      "tables.view",
      "reservations.view",
      "billing.view",
    ],
    limits: {},
  }),
  template({
    key: "kitchen_station",
    name: "Kitchen / Station",
    description: "Sees and updates tickets for their kitchen counter.",
    permissions: ["tickets.update", "orders.view", "menu.availability"],
    limits: {},
  }),
  template({
    key: "area_manager",
    name: "Area Manager",
    description: "Looks over several outlets: sales, orders, bills, expenses and the team. Does not run the floor.",
    permissions: [
      "reports.view",
      "reports.export",
      "business.view",
      "orders.view",
      "sessions.view",
      "tables.view",
      "billing.view",
      "customers.view",
      "customers.view_history",
      "customers.view_spend",
      "customers.view_feedback",
      "expenses.view",
      "menu.view",
      "staff.view",
      "settings.view",
    ],
    limits: {},
  }),
  template({
    key: "owner_view",
    name: "Owner (view only)",
    description: "Sees sales and reports for the whole business. Cannot confirm orders or use the kitchen.",
    permissions: [
      "reports.view",
      "reports.export",
      "business.view",
      "customers.view",
      "customers.view_history",
      "customers.view_spend",
      "customers.view_feedback",
      "expenses.view",
      "menu.view",
      "staff.view",
      "settings.view",
    ],
    limits: {},
  }),
  template({
    key: "inventory_manager",
    name: "Inventory Manager",
    description: "Keeps stock and purchases in order.",
    permissions: ["inventory.manage", "purchases.manage", "menu.view"],
    limits: {},
    module: "inventory",
  }),
];

export function templatesForNewOrganization(
  options: { inventoryEnabled?: boolean } = {},
): PermissionTemplate[] {
  return PERMISSION_TEMPLATES.filter((t) => t.module !== "inventory" || options.inventoryEnabled);
}
