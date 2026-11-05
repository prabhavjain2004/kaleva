/**
 * The catalogue of audited actions (Tech_1.7.3). Every sensitive operation writes one of these
 * in the same transaction as the change. A test checks that audit() accepts only listed actions
 * and that each sensitive operation in the product has an entry. Later phases append here.
 */
const BASE_ACTIONS = {
  // Identity and sessions
  "auth.password_reset": "Password was reset",
  "auth.sessions_revoked": "All sessions of a person were ended",

  // Tenancy
  "organization.created": "Restaurant was created",
  "organization.updated": "Restaurant details were changed",
  "organization.switched": "Active restaurant was switched",
  "branch.created": "Outlet was added",
  "branch.updated": "Outlet details were changed",

  // Access
  "permission_set.created": "Access level was created",
  "permission_set.updated": "Access level was changed",
  "permission_set.deleted": "Access level was deleted",
  "staff_assignment.created": "Access level was given to a team member",
  "staff_assignment.updated": "A team member's access was changed",
  "staff_assignment.removed": "A team member's access was removed",
  "membership.deactivated": "Team member was deactivated",
  "membership.reactivated": "Team member was reactivated",
  "membership.promoted": "Team member was made an Admin",
  "membership.demoted": "Admin was made a team member",
  "invitation.created": "Invitation was sent",
  "invitation.revoked": "Invitation was cancelled",
  "invitation.accepted": "Invitation was accepted",

  // Dashboards (A141)
  "dashboard.created": "A custom dashboard was created",
  "dashboard.updated": "A custom dashboard was changed",
  "dashboard.deleted": "A custom dashboard was deleted",

  // Setup (Phase 2)
  "branch_settings.updated": "Outlet ordering or billing setting was changed",
  "branch_hours.updated": "Opening hours were changed",
  "branch_hours.special_saved": "Special hours were set for a date",
  "branch_hours.special_removed": "Special hours were removed for a date",
  "branch_hours.open_now_changed": "The Open now switch was changed",
  "handle.claimed": "Page address was chosen",
  "handle.changed": "Page address was changed",
  "outlet_handle.set": "Outlet address was set",
  "public_page.updated": "Public page was changed",
  "area.created": "Area was added",
  "area.updated": "Area was changed",
  "area.deleted": "Area was removed",
  "table.created": "Table was added",
  "table.updated": "Table was changed",
  "qr.rotated": "Table QR code was replaced",
  "qr.revoked": "Table QR code was switched off",
  "qr.counter_created": "The Counter QR code was created",
  "station.created": "Kitchen counter was added",
  "station.updated": "Kitchen counter was changed",
  "station.deleted": "Kitchen counter was removed",
  "tax_rate.created": "Tax rate was added",
  "tax_details.updated": "Legal name or GSTIN was changed",
  "service_charge.updated": "Service charge was changed",

  // Menu
  "menu.published": "Menu item or category was published",
  "menu.unpublished": "Menu item or category was hidden from guests",
  "menu.deleted": "Menu item, category or extras group was deleted",
  "menu.price_changed": "A dish price was changed",
  "menu.imported": "Menu was imported from a file",

  // Service and tables (Phase 5)
  "session.transferred": "A table in use was moved to another table",
  "session.manual_closed": "A table session was closed manually",
  "table.waiter_assigned": "A waiter was assigned to a table",
  "table.waiter_unassigned": "A waiter was taken off a table",
  "table.cleaned": "A table was marked cleaned",
  "reservation.created": "A booking was added",
  "reservation.updated": "A booking was changed",
  "reservation.status_changed": "A booking was marked arrived, cancelled, no-show or completed",
  "reservation.seated": "A booking was seated at a table",
  "waitlist.added": "A party was added to the waitlist",
  "waitlist.seated": "A waitlist party was seated at a table",
  "waitlist.left": "A waitlist party left",
  "ticket.recalled": "The kitchen took a ready ticket back",
  "ticket.delay_flagged": "The kitchen said a ticket is running late",
  "ticket.cannot_make_flagged": "The kitchen said a dish cannot be made",
  "ticket.flag_resolved": "A kitchen flag was resolved",
  "order.cancelled": "An order was cancelled or voided",
  "order.created_by_staff": "A member of staff placed an order for a guest",
  "order.counter_ready": "A counter order was marked ready",
  "order.counter_collected": "A counter order was collected and paid",

  // Billing and payments (Phase 6)
  "bill.split": "A bill was divided into split parts",
  "bill.discount_applied": "A discount was added to a bill",
  "bill.line_comped": "An item was marked complimentary",
  "bill.line_voided": "An item was voided from a bill",
  "bill.voided": "An entire bill was voided",
  "bill.written_off": "A bill was settled with the unpaid amount written off when the table was closed",
  "bill.settled_on_table_close": "A bill was settled when the table was closed",
  "payment.recorded": "A payment was recorded on a bill",
  "bill.orders_added_after_payment": "Orders placed after a payment were added to the bill",
  "bill.refund_issued": "A refund was issued on a settled bill",
  "billing.reconciliation_recorded": "Daily cash count and reconciliation was recorded",

  // Reports and daily operations (Phase 7)
  "daily_close.closed": "A business day was closed with cash reconciliation",
  "daily_close.reopened": "A closed business day was reopened",
  "report.exported": "Report data was exported to CSV",

  // Platform & Subscriptions (Phase 8)
  "platform.sign_in": "Platform administrator signed in",
  "platform.sign_in_failed": "Platform sign-in failed",
  "support_access.granted": "Support access was opened",
  "support_access.used": "Support access was used to read data",
  "support_access.revoked": "Support access was closed",
  "subscription.plan_changed": "Subscription plan was changed",
  "feature_flag_override.updated": "Feature flag override was updated",
  "system_config.updated": "System configuration was changed",
  "subscription.trial_extended": "A restaurant's trial was extended",
  "platform_admin.created": "A Super Admin was added",
  "platform_admin.status_changed": "A Super Admin was turned on or off",
  "platform_admin.sessions_revoked": "A Super Admin's sign-ins were ended",
  "platform_admin.password_changed": "A Super Admin changed their password",
  "tenant.suspended": "Restaurant account was suspended",
  "tenant.reactivated": "Restaurant account was reactivated",
  "tenant.deletion_requested": "Restaurant deletion was requested with grace period",
  "tenant.deletion_cancelled": "Restaurant deletion was cancelled",
  "tenant.data_exported": "Restaurant full data was exported",
  "tenant.deleted": "Restaurant data was removed after the grace period",
  "tenant.data_export_requested": "A full data export was requested",
  "export.requested": "A large export was requested",
  "export.downloaded": "An export file was downloaded",
  "subscription.payment_received": "Subscription payment was received",
  "subscription.payment_failed": "Subscription payment failed",
  "subscription.status_changed": "Subscription moved to a new billing state",
  "subscription.cancelled": "Subscription was cancelled at the provider",
  "subscription.invoice_issued": "A subscription invoice was issued",
  "online_payment.created": "An online payment was started for a bill",
  "online_payment.recorded": "An online payment was confirmed and recorded",
  "online_payment.refund_needed": "A guest paid online but the payment could not be recorded, so it must be refunded",

  // Back office (Phase 9)
  "back_office_settings.updated": "Stock, purchasing or expense limits were changed",
  "ingredient.created": "Stock item was added",
  "ingredient.updated": "Stock item was changed",
  "stock.received": "Stock was received",
  "stock.adjusted": "Stock was counted or adjusted",
  "stock.wasted": "Stock was written off",
  "stock.transferred": "Stock was moved between outlets",
  "recipe.saved": "A recipe was saved",
  "supplier.created": "Supplier was added",
  "supplier.updated": "Supplier was changed",
  "purchase_order.created": "Purchase order was created",
  "purchase_order.sent": "Purchase order was sent to the supplier",
  "purchase_order.received": "Goods were received against a purchase order",
  "purchase_order.cancelled": "Purchase order was cancelled",
  "supplier_invoice.recorded": "A supplier invoice was recorded",
  "supplier_invoice.paid": "A supplier invoice was marked paid",
  "expense.created": "Expense was recorded",
  "expense.updated": "Expense was changed",
  "expense.approved": "Expense was approved",
  "expense.rejected": "Expense was rejected",
  "expense.paid": "Expense was marked paid",
  "expense.receipt_viewed": "A receipt picture was opened",
  "expense_category.created": "Expense category was added",
  "customer.created": "Guest record was created",
  "customer.updated": "Guest record was changed",
  "customer.consent_changed": "Guest communication consent was changed",
  "customer.phone_viewed": "A full guest phone number was viewed",
  "loyalty.adjusted": "Loyalty points were adjusted by hand",
  "loyalty.redeemed": "Loyalty points were redeemed",
  "coupon.created": "Coupon was created",
  "coupon.updated": "Coupon was changed",
  "coupon.released": "A coupon was given back after its bill was voided",
  "language.menu_translated": "A menu translation was saved",

  // Plans, billing and entitlements (Super Admin and owners)
  "billing_config.updated": "Billing settings were changed",
  "catalog.product_saved": "A product was saved in the catalogue",
  "catalog.price_saved": "A product price was saved",
  "promo.saved": "A promo code was saved",
  "billing.checkout_created": "A subscription payment was started",
  "billing.payment_succeeded": "A subscription payment was confirmed",
  "billing.payment_failed": "A subscription payment failed",
  "billing.payment_recorded": "An offline subscription payment was recorded",
  "billing.payment_refunded": "A subscription payment was refunded",
  "billing.autopay_started": "Autopay was set up for the subscription",
  "billing.autopay_stopped": "Autopay was switched off",
  "billing.autopay_status": "The payment provider changed the state of autopay",
  "billing.autopay_amount_mismatch": "An autopay charge did not match what was approved",
  "billing.autopay_charge_after_stop": "A charge arrived after autopay was stopped, and was refunded",
  "billing.autopay_zombie_stopped": "An autopay that had been dropped was approved late, and was stopped at the provider",
  "entitlement.granted": "Free days were added to an outlet's plan",
  "entitlement.trial_extended": "An outlet's trial was extended",
  "entitlement.addon_changed": "An add-on was switched on or off for an outlet",

  // Privacy and shared devices
  "customer.exported": "A guest list was exported",
  "customer.profile_viewed": "A guest's profile was opened",
  "staff_pin.set": "A team member's PIN was set",
  "staff_pin.cleared": "A team member's PIN was removed",
  "staff.switched": "A team member took over a shared device",
} as const;

/**
 * The readable menu history (Tech_3.4.3): one audit action per kind of change, `menu.<verb>`. The words are what the
 * history drawer shows beside each change.
 */
export const MENU_CHANGE_LABELS = {
  created: "Added",
  updated: "Changed",
  renamed: "Renamed",
  deleted: "Deleted",
  published: "Published",
  unpublished: "Hidden from guests",
  reordered: "Changed the order",
  moved: "Moved",
  duplicated: "Copied",
  extras_added: "Added a group of extras",
  extras_removed: "Removed a group of extras",
  outlet_price: "Changed the price at one outlet",
  outlet_reset: "Went back to the restaurant default",
  hidden_at_outlet: "Hidden at one outlet",
  shown_at_outlet: "Shown at one outlet",
  sold_out: "Marked sold out",
  available_again: "Marked available again",
  sold_out_everywhere: "Marked sold out everywhere",
  available_again_everywhere: "Marked available everywhere",
  daily_reset_on: "Turned on the daily reset of sold out",
  daily_reset_off: "Turned off the daily reset of sold out",
  schedule_set: "Set when it is served",
  schedule_cleared: "Removed the serving times",
  imported: "Imported from a file",
  featured_changed: "Changed the featured dishes",
} as const;
export type MenuChangeVerb = keyof typeof MENU_CHANGE_LABELS;

/** What happened to an outlet's plan or add-on (Tech_8.2.1), one audit action per kind: `entitlement_event.<type>`. */
export const ENTITLEMENT_EVENT_LABELS = {
  trial_started: "A trial started",
  trial_extended: "A trial was extended",
  activated: "A plan or add-on was activated",
  renewed: "A plan or add-on was renewed",
  granted: "Free days were granted",
  deactivated: "A plan or add-on was switched off",
  reactivated: "A plan or add-on was switched back on",
  expired: "A plan or add-on expired",
  refunded: "A payment was refunded",
} as const;
export type EntitlementEventType = keyof typeof ENTITLEMENT_EVENT_LABELS;

type Prefixed<P extends string, T extends Record<string, string>> = { [K in keyof T & string as `${P}.${K}`]: string };
function prefixed<P extends string, T extends Record<string, string>>(prefix: P, labels: T, wrap: (l: string) => string): Prefixed<P, T> {
  return Object.fromEntries(Object.entries(labels).map(([k, v]) => [`${prefix}.${k}`, wrap(v)])) as Prefixed<P, T>;
}

export const AUDIT_ACTIONS = {
  ...BASE_ACTIONS,
  "order.revised": "Staff changed an order before confirming it",
  ...prefixed("menu", MENU_CHANGE_LABELS, (l) => `Menu: ${l}`),
  ...prefixed("entitlement_event", ENTITLEMENT_EVENT_LABELS, (l) => l),
};

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export function isAuditAction(value: string): value is AuditAction {
  return Object.hasOwn(AUDIT_ACTIONS, value);
}
