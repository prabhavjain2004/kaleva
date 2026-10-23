import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { ingredients } from "../inventory/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * Suppliers and purchase orders (Tech_9.2, PRD_9.2, UX_9.2). A purchase order goes
 * Draft, Sent, Received (or Cancelled). Receiving creates stock movements, so every unit that
 * arrives is traceable to the order and the person who counted it.
 */
export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    gstin: text("gstin"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    unique("suppliers_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("suppliers_org_name_uq").on(t.organizationId, sql`lower(${t.name})`),
    ...tenantPolicies("suppliers"),
    ...platformReadPolicies("suppliers"),
  ],
);

export const PO_STATUSES = ["draft", "sent", "partially_received", "received", "cancelled"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

/** One counter per restaurant for readable order numbers (PO-0001), taken under a row lock. */
export const purchaseOrderCounters = pgTable(
  "purchase_order_counters",
  {
    organizationId: organizationId()
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    lastNumber: integer("last_number").notNull().default(0),
    ...timestamps(),
  },
  () => [...tenantPolicies("purchase_order_counters"), ...platformReadPolicies("purchase_order_counters")],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    supplierId: uuid("supplier_id").notNull(),
    poNumber: text("po_number").notNull(),
    status: text("status").notNull().default("draft"),
    expectedOn: date("expected_on", { mode: "string" }),
    notes: text("notes"),
    totalPaise: paise("total_paise").notNull().default(0),
    createdById: uuid("created_by_id").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique("purchase_orders_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "purchase_orders_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_orders_supplier_org_fk",
      columns: [t.supplierId, t.organizationId],
      foreignColumns: [suppliers.id, suppliers.organizationId],
    }).onDelete("restrict"),
    uniqueIndex("purchase_orders_number_uq").on(t.organizationId, t.poNumber),
    index("purchase_orders_branch_status_idx").on(t.branchId, t.status),
    check(
      "purchase_orders_status_chk",
      sql`${t.status} in ('draft', 'sent', 'partially_received', 'received', 'cancelled')`,
    ),
    ...branchPolicies("purchase_orders"),
    ...platformReadPolicies("purchase_orders"),
  ],
);

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    ingredientId: uuid("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "restrict" }),
    quantityOrdered: numeric("quantity_ordered", { precision: 14, scale: 3 }).notNull(),
    /** What one unit is expected to cost. The received cost can differ and is what counts. */
    unitCostPaise: paise("unit_cost_paise").notNull(),
    quantityReceived: numeric("quantity_received", { precision: 14, scale: 3 }).notNull().default("0"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "po_lines_po_org_fk",
      columns: [t.purchaseOrderId, t.organizationId],
      foreignColumns: [purchaseOrders.id, purchaseOrders.organizationId],
    }).onDelete("cascade"),
    index("po_lines_po_idx").on(t.purchaseOrderId),
    uniqueIndex("po_lines_ingredient_uq").on(t.purchaseOrderId, t.ingredientId),
    check("po_lines_qty_chk", sql`${t.quantityOrdered} > 0 and ${t.quantityReceived} >= 0`),
    check("po_lines_cost_chk", sql`${t.unitCostPaise} >= 0`),
    foreignKey({
      name: "po_lines_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    ...branchPolicies("purchase_order_lines"),
    ...platformReadPolicies("purchase_order_lines"),
  ],
);

/** The supplier's own invoice for an order, with a due date and whether it is paid (PRD_9.2.1). */
export const supplierInvoices = pgTable(
  "supplier_invoices",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    purchaseOrderId: uuid("purchase_order_id"),
    supplierId: uuid("supplier_id").notNull(),
    invoiceNumber: text("invoice_number").notNull(),
    invoiceDate: date("invoice_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    amountPaise: paise("amount_paise").notNull(),
    status: text("status").notNull().default("unpaid"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    notes: text("notes"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "supplier_invoices_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "supplier_invoices_supplier_org_fk",
      columns: [t.supplierId, t.organizationId],
      foreignColumns: [suppliers.id, suppliers.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "supplier_invoices_po_org_fk",
      columns: [t.purchaseOrderId, t.organizationId],
      foreignColumns: [purchaseOrders.id, purchaseOrders.organizationId],
    }).onDelete("set null"),
    uniqueIndex("supplier_invoices_number_uq").on(t.organizationId, t.supplierId, t.invoiceNumber),
    index("supplier_invoices_due_idx").on(t.organizationId, t.status, t.dueDate),
    check("supplier_invoices_status_chk", sql`${t.status} in ('unpaid', 'paid')`),
    check("supplier_invoices_amount_chk", sql`${t.amountPaise} > 0`),
    ...branchPolicies("supplier_invoices"),
    ...platformReadPolicies("supplier_invoices"),
  ],
);
