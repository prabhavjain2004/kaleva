import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

/**
 * Expenses (Tech_9.3, PRD_9.3, UX_9.3). Quick entry with a category, a date, a payment status and an
 * optional receipt. Expenses are never part of sales: no sales report reads these tables (UX_9.3.1).
 */
export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("expense_categories_org_name_uq").on(t.organizationId, sql`lower(${t.name})`),
    ...tenantPolicies("expense_categories"),
    ...platformReadPolicies("expense_categories"),
  ],
);

export const EXPENSE_APPROVAL = ["not_required", "pending", "approved", "rejected"] as const;
export type ExpenseApproval = (typeof EXPENSE_APPROVAL)[number];

export const expenseEntries = pgTable(
  "expense_entries",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "restrict" }),
    amountPaise: paise("amount_paise").notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    paymentStatus: text("payment_status").notNull().default("paid"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** A picture of the receipt, uploaded through the same checked path as menu pictures. */
    receiptAssetId: uuid("receipt_asset_id"),
    /** Legacy from the first schema. Unused. Kept so the migration only adds. */
    receiptUrl: text("receipt_url"),
    note: text("note"),
    /** An expense above the restaurant's limit waits for someone other than its author to approve it. */
    approvalStatus: text("approval_status").notNull().default("not_required"),
    createdById: uuid("created_by_id").notNull(),
    decidedById: uuid("decided_by_id"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "expense_entries_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    index("expense_entries_org_date_idx").on(t.organizationId, t.expenseDate),
    index("expense_entries_branch_idx").on(t.branchId, t.expenseDate),
    index("expense_entries_due_idx").on(t.organizationId, t.paymentStatus, t.dueDate),
    check("expense_entries_status_chk", sql`${t.paymentStatus} in ('paid', 'pending')`),
    check(
      "expense_entries_approval_chk",
      sql`${t.approvalStatus} in ('not_required', 'pending', 'approved', 'rejected')`,
    ),
    check("expense_entries_amount_chk", sql`${t.amountPaise} > 0`),
    // Someone other than the author decides (the service checks it too).
    check(
      "expense_entries_decider_chk",
      sql`${t.decidedById} is null or ${t.decidedById} <> ${t.createdById}`,
    ),
    ...branchPolicies("expense_entries"),
    ...platformReadPolicies("expense_entries"),
  ],
);
