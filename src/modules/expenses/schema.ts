import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, paise, timestamps } from "../../lib/db/columns";
import { branchPolicies, kalevaPlatform, tenantPolicies } from "../../lib/db/rls";
import { organizations, branches } from "../tenancy/schema";

/**
 * Expenses Module (Tech_9.3, PRD_9.3, UX_9.3).
 * Quick entry with categories, receipt photo support, and payment status tracking.
 * Note: Expenses never appear in sales reports (`UX_9.3.1`).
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
    uniqueIndex("expense_categories_org_name_uq").on(t.organizationId, t.name),
    ...tenantPolicies("expense_categories"),
    pgPolicy("expense_categories_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);

export const expenseEntries = pgTable(
  "expense_entries",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId().references(() => branches.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "restrict" }),
    amountPaise: paise("amount_paise").notNull(),
    expenseDate: text("expense_date").notNull(), // YYYY-MM-DD
    paymentStatus: text("payment_status").notNull().default("paid"), // 'paid' | 'pending'
    receiptUrl: text("receipt_url"),
    note: text("note"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("expense_entries_org_date_idx").on(t.organizationId, t.expenseDate),
    index("expense_entries_branch_idx").on(t.branchId, t.expenseDate),
    check("expense_entries_status_chk", sql`${t.paymentStatus} in ('paid', 'pending')`),
    ...branchPolicies("expense_entries"),
    pgPolicy("expense_entries_platform_read", {
      for: "select",
      to: kalevaPlatform,
      using: sql`true`,
    }),
  ],
);
