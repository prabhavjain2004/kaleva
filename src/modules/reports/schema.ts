import { sql } from "drizzle-orm";
import { date, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps } from "@/lib/db/columns";
import { isTestColumn } from "@/lib/db/test-flag";
import { branchPolicies, platformReadPolicies } from "@/lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

export const DAILY_CLOSE_STATUSES = ["closed", "reopened"] as const;
export type DailyCloseStatus = (typeof DAILY_CLOSE_STATUSES)[number];

export type TenderSummaryItem = {
  count: number;
  amountPaise: number;
};

/**
 * Daily closing table (Tech_7.2.1, PRD_7.2).
 * Formally marks a business day as closed for an outlet, snapshotting sales,
 * collections, variance, open tables, and unsettled orders.
 */
export const dailyCloses = pgTable(
  "daily_closes",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    businessDate: date("business_date").notNull(),
    status: text("status", { enum: DAILY_CLOSE_STATUSES }).notNull().default("closed"),

    totalBillsCount: integer("total_bills_count").notNull().default(0),
    totalBilledPaise: paise("total_billed_paise").notNull().default(0),
    grossSalesPaise: paise("gross_sales_paise").notNull().default(0),
    discountsPaise: paise("discounts_paise").notNull().default(0),
    netSalesPaise: paise("net_sales_paise").notNull().default(0),
    taxesPaise: paise("taxes_paise").notNull().default(0),
    serviceChargePaise: paise("service_charge_paise").notNull().default(0),
    roundOffPaise: paise("round_off_paise").notNull().default(0),
    /** Bills settled on this day by closing a table with money still owing (issue #55). */
    writtenOffPaise: paise("written_off_paise").notNull().default(0),

    expectedCashPaise: paise("expected_cash_paise").notNull().default(0),
    countedCashPaise: paise("counted_cash_paise").notNull().default(0),
    variancePaise: paise("variance_paise").notNull().default(0),

    byMethod: jsonb("by_method").$type<Record<string, TenderSummaryItem>>().notNull().default({}),

    openSessionsCount: integer("open_sessions_count").notNull().default(0),
    unsettledPaise: paise("unsettled_paise").notNull().default(0),
    notes: text("notes"),

    closedById: uuid("closed_by_id").notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),

    reopenedById: uuid("reopened_by_id"),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    reopenReason: text("reopen_reason"),

    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "daily_closes_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("daily_closes_branch_date_uniq")
      .on(t.branchId, t.businessDate)
      .where(sql`${t.isTest} = false`),
    index("daily_closes_org_date_idx").on(t.organizationId, t.businessDate),
    ...branchPolicies("daily_closes"),
    ...platformReadPolicies("daily_closes"),
  ],
);
