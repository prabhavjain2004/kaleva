import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { isTestColumn } from "../../lib/db/test-flag";
import { branchPolicies, platformReadPolicies, systemPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";
import { orders, tableSessions } from "../orders/schema";

export const BILL_STATUSES = ["open", "partially_paid", "paid", "void"] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

export const PAYMENT_METHODS = ["cash", "upi_manual", "card_manual", "other", "online"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ADJUSTMENT_TYPES = [
  "percent_discount",
  "amount_discount",
  "comp",
  "void",
  "coupon",
] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export type TaxBreakupItem = {
  rateName: string;
  rateBp: number;
  taxablePaise: number;
  taxPaise: number;
};

export type ModifierSnapshot = {
  id: string;
  name: string;
  priceDeltaPaise: number;
};

/**
 * Bills table (Tech_6.2.1).
 * One live bill per table session, recalculated from confirmed, non-cancelled orders
 * until frozen at first payment.
 */
export const bills = pgTable(
  "bills",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    tableSessionId: uuid("table_session_id")
      .notNull()
      .references(() => tableSessions.id, { onDelete: "cascade" }),
    billNumber: integer("bill_number").notNull().default(1),
    invoiceNumber: text("invoice_number"),
    invoiceDate: date("invoice_date", { mode: "string" }),
    status: text("status").notNull().default("open"),
    pricingMode: text("pricing_mode").notNull().default("tax_exclusive"),

    // Financial totals (all integer paise)
    subtotalPaise: paise("subtotal_paise").notNull().default(0),
    discountPaise: paise("discount_paise").notNull().default(0),
    serviceChargePaise: paise("service_charge_paise").notNull().default(0),
    taxTotalPaise: paise("tax_total_paise").notNull().default(0),
    roundOffPaise: paise("round_off_paise").notNull().default(0),
    totalPaise: paise("total_paise").notNull().default(0),
    paidPaise: paise("paid_paise").notNull().default(0),
    refundedPaise: paise("refunded_paise").notNull().default(0),
    duePaise: paise("due_paise").notNull().default(0),

    taxBreakup: jsonb("tax_breakup").$type<TaxBreakupItem[]>().notNull().default([]),

    frozenAt: timestamp("frozen_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedReason: text("voided_reason"),
    voidedBy: uuid("voided_by"),

    /**
     * What the restaurant gave up when staff closed the table with money still owing (issue #55). The bill is settled for the
     * amount that was served: `paid_paise + written_off_paise` is its total. Zero for every other bill.
     */
    writtenOffPaise: paise("written_off_paise").notNull().default(0),
    writtenOffReason: text("written_off_reason"),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "bills_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("bills_id_org_uq").on(t.id, t.organizationId),
    index("bills_session_idx").on(t.tableSessionId),
    // One restaurant, one GSTIN: no two bills may print the same invoice number (braindump A59).
    uniqueIndex("bills_invoice_number_uq")
      .on(t.organizationId, t.invoiceNumber)
      .where(sql`${t.invoiceNumber} is not null`),
    index("bills_branch_status_idx").on(t.branchId, t.status),
    check("bills_status_chk", sql`${t.status} in ('open', 'partially_paid', 'paid', 'void')`),
    ...branchPolicies("bills"),
    ...platformReadPolicies("bills"),
  ],
);

/**
 * Bill lines table (Tech_6.2.1).
 * Snapshots of item lines from confirmed orders on the session.
 */
export const billLines = pgTable(
  "bill_lines",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    orderLineId: uuid("order_line_id").notNull(),

    itemName: text("item_name").notNull(),
    variantName: text("variant_name").notNull(),
    quantity: integer("quantity").notNull().default(1),
    unitPricePaise: paise("unit_price_paise").notNull(),
    modifiers: jsonb("modifiers").$type<ModifierSnapshot[]>().notNull().default([]),

    grossPaise: paise("gross_paise").notNull(),
    discountPaise: paise("discount_paise").notNull().default(0),
    netPaise: paise("net_paise").notNull(),

    taxRateName: text("tax_rate_name").notNull().default("No tax"),
    taxRateBp: integer("tax_rate_bp").notNull().default(0),
    taxPaise: paise("tax_paise").notNull().default(0),

    status: text("status").notNull().default("active"),
    adjustmentReason: text("adjustment_reason"),
    compedBy: uuid("comped_by"),
    voidedBy: uuid("voided_by"),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "bill_lines_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("bill_lines_id_org_uq").on(t.id, t.organizationId),
    index("bill_lines_bill_idx").on(t.billId),
    check("bill_lines_status_chk", sql`${t.status} in ('active', 'comped', 'voided')`),
    ...branchPolicies("bill_lines"),
    ...platformReadPolicies("bill_lines"),
  ],
);

/**
 * Bill adjustments table (Tech_6.3.1).
 * Records percent/amount discounts, comps, and voids with reason and approver.
 */
export const billAdjustments = pgTable(
  "bill_adjustments",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    billLineId: uuid("bill_line_id"),
    type: text("type").notNull(),
    percentBp: integer("percent_bp"),
    amountPaise: paise("amount_paise").notNull().default(0),
    reason: text("reason").notNull(),
    appliedById: uuid("applied_by_id").notNull(),
    approvedById: uuid("approved_by_id"),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "bill_adjustments_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("bill_adjustments_id_org_uq").on(t.id, t.organizationId),
    index("bill_adjustments_bill_idx").on(t.billId),
    check(
      "bill_adjustments_type_chk",
      sql`${t.type} in ('percent_discount', 'amount_discount', 'comp', 'void', 'coupon')`,
    ),
    ...branchPolicies("bill_adjustments"),
    ...platformReadPolicies("bill_adjustments"),
  ],
);

/**
 * Payments table (Tech_6.4.1).
 * Records payment tenders with method, amount, change, and idempotency protection.
 */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    tenderedPaise: paise("tendered_paise"),
    changePaise: paise("change_paise"),
    reference: text("reference"),
    status: text("status").notNull().default("completed"),
    idempotencyKey: text("idempotency_key").notNull(),
    /** The person who took the payment. Null when the system recorded it (a verified online payment). */
    recordedById: uuid("recorded_by_id"),
    businessDate: text("business_date").notNull(),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "payments_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("payments_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("payments_org_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    index("payments_bill_idx").on(t.billId),
    index("payments_branch_date_idx").on(t.branchId, t.businessDate),
    check(
      "payments_method_chk",
      sql`${t.method} in ('cash', 'upi_manual', 'card_manual', 'other', 'online')`,
    ),
    check("payments_status_chk", sql`${t.status} in ('completed', 'refunded')`),
    ...branchPolicies("payments"),
    ...platformReadPolicies("payments"),
  ],
);

/**
 * Bill splits table (Tech_6.4.3).
 * Supports dividing a bill by amount, item, or person.
 */
export const billSplits = pgTable(
  "bill_splits",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    splitType: text("split_type").notNull(),
    label: text("label").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    status: text("status").notNull().default("pending"),
    paymentId: uuid("payment_id"),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "bill_splits_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("bill_splits_id_org_uq").on(t.id, t.organizationId),
    index("bill_splits_bill_idx").on(t.billId),
    check("bill_splits_type_chk", sql`${t.splitType} in ('by_amount', 'by_item', 'by_person')`),
    check("bill_splits_status_chk", sql`${t.status} in ('pending', 'paid')`),
    ...branchPolicies("bill_splits"),
    ...platformReadPolicies("bill_splits"),
  ],
);

/**
 * Refunds and corrections table (Tech_6.7.1).
 * Corrections to closed bills add rows here; original bills remain immutable.
 */
export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),
    amountPaise: paise("amount_paise").notNull(),
    reason: text("reason").notNull(),
    notes: text("notes"),
    issuedById: uuid("issued_by_id").notNull(),
    businessDate: text("business_date").notNull(),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "refunds_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("refunds_id_org_uq").on(t.id, t.organizationId),
    index("refunds_bill_idx").on(t.billId),
    index("refunds_branch_date_idx").on(t.branchId, t.businessDate),
    ...branchPolicies("refunds"),
    ...platformReadPolicies("refunds"),
  ],
);

/**
 * Gapless invoice sequences (Tech_6.6.2).
 * Sequence per outlet per financial year.
 */
export const invoiceSequences = pgTable(
  "invoice_sequences",
  {
    branchId: uuid("branch_id").notNull(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    financialYear: text("financial_year").notNull(), // e.g. '2026-27'
    lastSequence: integer("last_sequence").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.branchId, t.financialYear] }),
    foreignKey({
      name: "invoice_seq_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    index("invoice_seq_org_idx").on(t.organizationId),
    ...branchPolicies("invoice_sequences"),
    ...platformReadPolicies("invoice_sequences"),
  ],
);

/**
 * Daily reconciliation records (Tech_6.8.1).
 * Compares expected payments with counted cash and records variance.
 */
export const reconciliationRecords = pgTable(
  "reconciliation_records",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    businessDate: text("business_date").notNull(),

    totalBillsCount: integer("total_bills_count").notNull().default(0),
    totalBilledPaise: paise("total_billed_paise").notNull().default(0),
    totalPaidPaise: paise("total_paid_paise").notNull().default(0),
    totalRefundedPaise: paise("total_refunded_paise").notNull().default(0),
    netCollectedPaise: paise("net_collected_paise").notNull().default(0),

    byMethod: jsonb("by_method")
      .$type<Record<string, { count: number; amountPaise: number }>>()
      .notNull()
      .default({}),

    countedCashPaise: paise("counted_cash_paise"),
    variancePaise: paise("variance_paise"),
    notes: text("notes"),
    closedById: uuid("closed_by_id"),
    closedAt: timestamp("closed_at", { withTimezone: true }),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "reconciliation_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    unique("reconciliation_id_org_uq").on(t.id, t.organizationId),
    uniqueIndex("reconciliation_branch_date_uq").on(t.branchId, t.businessDate),
    ...branchPolicies("reconciliation_records"),
    ...platformReadPolicies("reconciliation_records"),
  ],
);

export const ONLINE_ATTEMPT_STATUSES = ["created", "paid", "failed", "expired", "refund_needed"] as const;
export type OnlineAttemptStatus = (typeof ONLINE_ATTEMPT_STATUSES)[number];

/**
 * An online payment started for a bill (Tech_8.4.1). Created when a guest or the cashier opens the
 * pay link, completed only by a verified gateway webhook: a redirect or a success page never marks a
 * bill paid. `provider_order_id` is the gateway's id for the attempt, unique per provider.
 */
export const onlinePaymentAttempts = pgTable(
  "online_payment_attempts",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    billId: uuid("bill_id")
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerOrderId: text("provider_order_id").notNull(),
    providerPaymentId: text("provider_payment_id"),
    amountPaise: paise("amount_paise").notNull(),
    status: text("status").notNull().default("created"),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),
    failureReason: text("failure_reason"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "online_attempts_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("online_attempts_provider_order_uq").on(t.provider, t.providerOrderId),
    index("online_attempts_bill_idx").on(t.billId),
    check("online_attempts_status_chk", sql`${t.status} in ('created', 'paid', 'failed', 'expired', 'refund_needed')`),
    check("online_attempts_amount_chk", sql`${t.amountPaise} > 0`),
    ...branchPolicies("online_payment_attempts"),
    // The gateway's webhook finds an attempt by the gateway's order id, across restaurants.
    ...systemPolicies("online_payment_attempts"),
    ...platformReadPolicies("online_payment_attempts"),
  ],
);
