import { and, eq, gt, gte, inArray, isNull, lte, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Tx } from "@/lib/db";
import { excludeTestRows } from "@/lib/db/test-flag";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { businessDate as businessDateAt, DEFAULT_CUTOFF, DEFAULT_TIMEZONE } from "@/lib/time";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible, currentBusinessDate, getBranchDetails } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import {
  bills,
  billLines,
  billAdjustments,
  lockBusinessDay,
  payments,
  refunds,
} from "@/modules/billing";
import { getUsersByIds } from "@/modules/identity";
import { splitCloseNote } from "@/modules/orders";
import { orders, orderLines, tableSessions } from "@/modules/orders/schema";
import { tables } from "@/modules/tables/schema";
import { menuCategories, menuItems } from "@/modules/menu/schema";
import { assertBusinessDate, assertReportRange, billNetSalesPaise } from "./figures";
import { dailyCloses, type TenderSummaryItem } from "./schema";

const DAY_MS = 86_400_000;

export type ReportFilter = {
  branchId?: string;
  from?: string; // YYYY-MM-DD
  to?: string;   // YYYY-MM-DD
};

export type OverviewReport = {
  totalBillsCount: number;
  grossSalesPaise: number;
  discountsPaise: number;
  netSalesPaise: number;
  taxesPaise: number;
  serviceChargePaise: number;
  roundOffPaise: number;
  totalBilledPaise: number;
  collectedPaise: number;
  refundedPaise: number;
  netCollectedPaise: number;
  /** Unpaid amounts given up when staff closed a table, on the bills paid in the range (issue #55). */
  writtenOffPaise: number;
  /** Bills that are open or part paid right now, with what is still to collect on them. They are not sales yet. */
  openBillsCount: number;
  outstandingPaise: number;
  aovPaise: number;
  dailyTrend: {
    date: string;
    totalBilledPaise: number;
    netSalesPaise: number;
    billsCount: number;
    collectedPaise: number;
  }[];
};

export type ItemPerformanceItem = {
  itemName: string;
  variantName: string;
  quantitySold: number;
  grossPaise: number;
  discountPaise: number;
  netPaise: number;
};

export type CategoryPerformanceItem = {
  categoryName: string;
  quantitySold: number;
  netPaise: number;
  sharePercent: number;
};

export type PaymentMethodSummaryItem = {
  method: string;
  count: number;
  amountPaise: number;
  sharePercent: number;
};

export type DiscountsVoidsReport = {
  summary: {
    percentDiscountsCount: number;
    percentDiscountsPaise: number;
    amountDiscountsCount: number;
    amountDiscountsPaise: number;
    compsCount: number;
    compsPaise: number;
    voidsCount: number;
    voidsPaise: number;
  };
  adjustments: {
    id: string;
    billId: string;
    type: string;
    amountPaise: number;
    reason: string;
    appliedById: string;
    approvedById: string | null;
    createdAt: string;
  }[];
};

export type DailyCloseView = {
  id?: string;
  branchId: string;
  businessDate: string;
  isClosed: boolean;
  status: "open" | "closed" | "reopened";
  totalBillsCount: number;
  totalBilledPaise: number;
  netSalesPaise: number;
  taxesPaise: number;
  serviceChargePaise: number;
  discountsPaise: number;
  roundOffPaise: number;
  /** Unpaid amounts given up when staff closed a table, on the bills settled on this day (issue #55). */
  writtenOffPaise: number;
  expectedCashPaise: number;
  countedCashPaise: number | null;
  variancePaise: number | null;
  byMethod: Record<string, TenderSummaryItem>;
  openSessionsCount: number;
  unsettledPaise: number;
  notes: string | null;
  closedById: string | null;
  closedAt: string | null;
  reopenedById: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
};

/**
 * Sales are paid bills (a bill that is only open is not a sale yet), placed on the business date the bill was paid in full,
 * which is its invoice date. Practice orders never count (issue #49). `from` and `to` are the outlet's business dates, not
 * UTC days (issue #47).
 */
function paidBillConditions(filter: ReportFilter): SQL[] {
  const conditions: SQL[] = [eq(bills.status, "paid"), excludeTestRows(bills.isTest)];
  if (filter.branchId) conditions.push(eq(bills.branchId, filter.branchId));
  if (filter.from) conditions.push(gte(bills.invoiceDate, filter.from));
  if (filter.to) conditions.push(lte(bills.invoiceDate, filter.to));
  return conditions;
}

/** Payments and refunds carry the business date they were taken or paid out on. Practice rows are left out. */
function moneyConditions(
  table: { branchId: AnyPgColumn; businessDate: AnyPgColumn; isTest: AnyPgColumn },
  filter: ReportFilter,
): SQL[] {
  const conditions: SQL[] = [excludeTestRows(table.isTest)];
  if (filter.branchId) conditions.push(eq(table.branchId, filter.branchId));
  if (filter.from) conditions.push(gte(table.businessDate, filter.from));
  if (filter.to) conditions.push(lte(table.businessDate, filter.to));
  return conditions;
}

/**
 * 7.1 & 7.3: Overview KPI and sales trend report.
 */
export const getOverviewReport = defineService(
  "reports.getOverviewReport",
  async (ctx: TenantContext, filter: ReportFilter = {}): Promise<OverviewReport> => {
    if (!can(ctx, "reports.view", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have access to view reports.");
    }
    assertReportRange(filter);

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) {
        await assertBranchVisible(tx, filter.branchId);
      }

      const matchBills = await tx
        .select()
        .from(bills)
        .where(and(...paidBillConditions(filter)));

      const totalBillsCount = matchBills.length;
      let totalBilledPaise = 0;
      let grossSalesPaise = 0;
      let discountsPaise = 0;
      let netSalesPaise = 0;
      let taxesPaise = 0;
      let serviceChargePaise = 0;
      let roundOffPaise = 0;
      let writtenOffPaise = 0;

      const dailyMap = new Map<
        string,
        { totalBilledPaise: number; netSalesPaise: number; billsCount: number; collectedPaise: number }
      >();
      const dayStat = (date: string) => {
        let stat = dailyMap.get(date);
        if (!stat) {
          stat = { totalBilledPaise: 0, netSalesPaise: 0, billsCount: 0, collectedPaise: 0 };
          dailyMap.set(date, stat);
        }
        return stat;
      };

      for (const b of matchBills) {
        const billNet = billNetSalesPaise(b);
        totalBilledPaise += b.totalPaise;
        grossSalesPaise += b.subtotalPaise;
        discountsPaise += b.discountPaise;
        netSalesPaise += billNet;
        taxesPaise += b.taxTotalPaise;
        serviceChargePaise += b.serviceChargePaise;
        roundOffPaise += b.roundOffPaise;
        writtenOffPaise += b.writtenOffPaise;

        const stat = dayStat(b.invoiceDate ?? "");
        stat.totalBilledPaise += b.totalPaise;
        stat.netSalesPaise += billNet;
        stat.billsCount += 1;
      }

      // Money in and out is counted on the day it moved, not on the day the bill was made (issue #47).
      const paymentRows = await tx
        .select({ amountPaise: payments.amountPaise, businessDate: payments.businessDate })
        .from(payments)
        .where(and(...moneyConditions(payments, filter)));
      let collectedPaise = 0;
      for (const p of paymentRows) {
        collectedPaise += p.amountPaise;
        dayStat(p.businessDate).collectedPaise += p.amountPaise;
      }

      const refundRows = await tx
        .select({ amountPaise: refunds.amountPaise })
        .from(refunds)
        .where(and(...moneyConditions(refunds, filter)));
      const refundedPaise = refundRows.reduce((sum, r) => sum + r.amountPaise, 0);

      // Bills still open are shown on their own. They have no business date yet, so this is how things stand now.
      const openConditions: SQL[] = [
        inArray(bills.status, ["open", "partially_paid"]),
        gt(bills.totalPaise, 0),
        excludeTestRows(bills.isTest),
      ];
      if (filter.branchId) openConditions.push(eq(bills.branchId, filter.branchId));
      const openBills = await tx
        .select({ duePaise: bills.duePaise })
        .from(bills)
        .where(and(...openConditions));
      const openBillsCount = openBills.length;
      const outstandingPaise = openBills.reduce((sum, b) => sum + b.duePaise, 0);

      const netCollectedPaise = Math.max(0, collectedPaise - refundedPaise);
      const aovPaise = totalBillsCount > 0 ? Math.round(totalBilledPaise / totalBillsCount) : 0;

      const dailyTrend = Array.from(dailyMap.entries())
        .filter(([date]) => date !== "")
        .map(([date, val]) => ({
          date,
          totalBilledPaise: val.totalBilledPaise,
          netSalesPaise: val.netSalesPaise,
          billsCount: val.billsCount,
          collectedPaise: val.collectedPaise,
        }))
        .sort((x, y) => x.date.localeCompare(y.date));

      return {
        totalBillsCount,
        grossSalesPaise,
        discountsPaise,
        netSalesPaise,
        taxesPaise,
        serviceChargePaise,
        roundOffPaise,
        totalBilledPaise,
        collectedPaise,
        refundedPaise,
        netCollectedPaise,
        writtenOffPaise,
        openBillsCount,
        outstandingPaise,
        aovPaise,
        dailyTrend,
      };
    });
  },
);

/**
 * 7.3: Item & Category sales performance report.
 */
export const getItemPerformanceReport = defineService(
  "reports.getItemPerformanceReport",
  async (
    ctx: TenantContext,
    filter: ReportFilter = {},
  ): Promise<{ items: ItemPerformanceItem[]; categories: CategoryPerformanceItem[] }> => {
    if (!can(ctx, "reports.view", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have access to view reports.");
    }
    assertReportRange(filter);

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      const matchBills = await tx
        .select({ id: bills.id })
        .from(bills)
        .where(and(...paidBillConditions(filter)));
      if (matchBills.length === 0) return { items: [], categories: [] };

      const billIds = matchBills.map((b) => b.id);
      const lines = await tx
        .select()
        .from(billLines)
        .where(inArray(billLines.billId, billIds));

      const itemMap = new Map<string, ItemPerformanceItem>();
      let totalNet = 0;

      for (const line of lines) {
        if (line.status === "voided") continue;
        const key = `${line.itemName}__${line.variantName}`;
        const item = itemMap.get(key) ?? {
          itemName: line.itemName,
          variantName: line.variantName,
          quantitySold: 0,
          grossPaise: 0,
          discountPaise: 0,
          netPaise: 0,
        };

        item.quantitySold += line.quantity;
        item.grossPaise += line.grossPaise;
        item.discountPaise += line.discountPaise;
        item.netPaise += line.netPaise;
        totalNet += line.netPaise;

        itemMap.set(key, item);
      }

      const items = Array.from(itemMap.values()).sort((a, b) => b.netPaise - a.netPaise);

      // Category grouping via orderLines -> menuItems -> menuCategories
      const orderLineIds = lines
        .map((l) => l.orderLineId)
        .filter((id): id is string => Boolean(id));

      const oLines =
        orderLineIds.length > 0
          ? await tx
              .select({ id: orderLines.id, itemId: orderLines.itemId })
              .from(orderLines)
              .where(inArray(orderLines.id, orderLineIds))
          : [];

      const itemIds = oLines
        .map((o) => o.itemId)
        .filter((id): id is string => Boolean(id));

      const mItems =
        itemIds.length > 0
          ? await tx
              .select({ id: menuItems.id, categoryId: menuItems.categoryId })
              .from(menuItems)
              .where(inArray(menuItems.id, itemIds))
          : [];

      const catIds = mItems
        .map((m) => m.categoryId)
        .filter((id): id is string => Boolean(id));

      const mCats =
        catIds.length > 0
          ? await tx
              .select({ id: menuCategories.id, name: menuCategories.name })
              .from(menuCategories)
              .where(inArray(menuCategories.id, catIds))
          : [];

      const orderLineToItem = new Map(oLines.map((o) => [o.id, o.itemId]));
      const itemToCatId = new Map(mItems.map((m) => [m.id, m.categoryId]));
      const catIdToName = new Map(mCats.map((c) => [c.id, c.name]));

      const catMap = new Map<string, { quantitySold: number; netPaise: number }>();
      for (const line of lines) {
        if (line.status === "voided") continue;
        const itemId = line.orderLineId ? orderLineToItem.get(line.orderLineId) : undefined;
        const catId = itemId ? itemToCatId.get(itemId) : undefined;
        const catName = (catId ? catIdToName.get(catId) : undefined) || "General";

        const cat = catMap.get(catName) ?? { quantitySold: 0, netPaise: 0 };
        cat.quantitySold += line.quantity;
        cat.netPaise += line.netPaise;
        catMap.set(catName, cat);
      }

      const categories: CategoryPerformanceItem[] = Array.from(catMap.entries())
        .map(([name, stat]) => ({
          categoryName: name,
          quantitySold: stat.quantitySold,
          netPaise: stat.netPaise,
          sharePercent: totalNet > 0 ? Math.round((stat.netPaise / totalNet) * 100) : 100,
        }))
        .sort((a, b) => b.netPaise - a.netPaise);

      return { items, categories };
    });
  },
);

/**
 * 7.3: Payment methods & collections report.
 */
export const getPaymentMethodsReport = defineService(
  "reports.getPaymentMethodsReport",
  async (
    ctx: TenantContext,
    filter: ReportFilter = {},
  ): Promise<{ methods: PaymentMethodSummaryItem[]; totalCollectedPaise: number; totalRefundedPaise: number }> => {
    if (!can(ctx, "reports.view", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have access to view reports.");
    }
    assertReportRange(filter);

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      const rows = await tx
        .select()
        .from(payments)
        .where(and(...moneyConditions(payments, filter)));

      const methodMap = new Map<string, { count: number; amountPaise: number }>();
      let totalCollectedPaise = 0;

      for (const p of rows) {
        const m = methodMap.get(p.method) ?? { count: 0, amountPaise: 0 };
        m.count += 1;
        m.amountPaise += p.amountPaise;
        totalCollectedPaise += p.amountPaise;
        methodMap.set(p.method, m);
      }

      const refRows = await tx
        .select()
        .from(refunds)
        .where(and(...moneyConditions(refunds, filter)));

      const totalRefundedPaise = refRows.reduce((sum, r) => sum + r.amountPaise, 0);

      const methods: PaymentMethodSummaryItem[] = Array.from(methodMap.entries())
        .map(([method, stat]) => ({
          method,
          count: stat.count,
          amountPaise: stat.amountPaise,
          sharePercent:
            totalCollectedPaise > 0 ? Math.round((stat.amountPaise / totalCollectedPaise) * 100) : 0,
        }))
        .sort((a, b) => b.amountPaise - a.amountPaise);

      return { methods, totalCollectedPaise, totalRefundedPaise };
    });
  },
);

/**
 * 7.3: Discounts, comps and voids report.
 */
export const getDiscountsAndVoidsReport = defineService(
  "reports.getDiscountsAndVoidsReport",
  async (ctx: TenantContext, filter: ReportFilter = {}): Promise<DiscountsVoidsReport> => {
    if (!can(ctx, "reports.view", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have access to view reports.");
    }
    assertReportRange(filter);

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      // An adjustment has a time, not a business date. Fetch a window wide enough to hold every outlet's days (time zones
      // differ by at most a day, plus the cut-off), then keep the ones whose business date is in range (issue #47).
      const adjConditions: SQL[] = [excludeTestRows(billAdjustments.isTest)];
      if (filter.branchId) adjConditions.push(eq(billAdjustments.branchId, filter.branchId));
      if (filter.from) {
        adjConditions.push(gte(billAdjustments.createdAt, new Date(Date.parse(`${filter.from}T00:00:00Z`) - 2 * DAY_MS)));
      }
      if (filter.to) {
        adjConditions.push(lte(billAdjustments.createdAt, new Date(Date.parse(`${filter.to}T00:00:00Z`) + 3 * DAY_MS)));
      }

      const candidateRows = await tx
        .select()
        .from(billAdjustments)
        .where(and(...adjConditions));

      const clocks = new Map<string, { timezone: string; cutoff: string }>();
      for (const branchId of new Set(candidateRows.map((r) => r.branchId))) {
        const details = await getBranchDetails(tx, branchId);
        clocks.set(branchId, {
          timezone: details?.timezone ?? DEFAULT_TIMEZONE,
          cutoff: details?.businessDayCutoff ?? DEFAULT_CUTOFF,
        });
      }
      const rows = candidateRows.filter((r) => {
        const clock = clocks.get(r.branchId)!;
        const day = businessDateAt(r.createdAt, clock.timezone, clock.cutoff);
        return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
      });

      let percentDiscountsCount = 0;
      let percentDiscountsPaise = 0;
      let amountDiscountsCount = 0;
      let amountDiscountsPaise = 0;
      let compsCount = 0;
      let compsPaise = 0;
      let voidsCount = 0;
      let voidsPaise = 0;

      // Look up bills for adjustments where amountPaise was computed on the bill
      const adjBillIds = [...new Set(rows.map((r) => r.billId))];
      const adjBills =
        adjBillIds.length > 0
          ? await tx
              .select({ id: bills.id, subtotalPaise: bills.subtotalPaise, discountPaise: bills.discountPaise })
              .from(bills)
              .where(inArray(bills.id, adjBillIds))
          : [];
      const billMap = new Map(adjBills.map((b) => [b.id, b]));

      for (const a of rows) {
        let effAmount = a.amountPaise;
        if (effAmount === 0 && a.type === "percent_discount") {
          const b = billMap.get(a.billId);
          if (b && a.percentBp) {
            effAmount = Math.round((b.subtotalPaise * a.percentBp) / 10000);
          } else if (b) {
            effAmount = b.discountPaise;
          }
        }

        if (a.type === "percent_discount") {
          percentDiscountsCount += 1;
          percentDiscountsPaise += effAmount;
        } else if (a.type === "amount_discount") {
          amountDiscountsCount += 1;
          amountDiscountsPaise += effAmount;
        } else if (a.type === "comp") {
          compsCount += 1;
          compsPaise += effAmount;
        } else if (a.type === "void") {
          voidsCount += 1;
          voidsPaise += effAmount;
        }
      }

      return {
        summary: {
          percentDiscountsCount,
          percentDiscountsPaise,
          amountDiscountsCount,
          amountDiscountsPaise,
          compsCount,
          compsPaise,
          voidsCount,
          voidsPaise,
        },
        adjustments: rows.map((r) => {
          let effAmount = r.amountPaise;
          if (effAmount === 0 && r.type === "percent_discount") {
            const b = billMap.get(r.billId);
            if (b && r.percentBp) {
              effAmount = Math.round((b.subtotalPaise * r.percentBp) / 10000);
            } else if (b) {
              effAmount = b.discountPaise;
            }
          }
          return {
            id: r.id,
            billId: r.billId,
            type: r.type,
            amountPaise: effAmount,
            reason: r.reason,
            appliedById: r.appliedById,
            approvedById: r.approvedById,
            createdAt: r.createdAt.toISOString(),
          };
        }),
      };
    });
  },
);

export type UnpaidClosureRow = {
  sessionId: string;
  tableLabel: string;
  closedByName: string;
  reason: string;
  note: string | null;
  unpaidPaise: number;
  closedAt: string;
};

/** Tables staff closed with money unpaid (issue #74). Kept apart from sales: the total is never part of revenue. */
export type UnpaidClosuresReport = {
  count: number;
  totalPaise: number;
  rows: UnpaidClosureRow[];
};

/**
 * Tables closed by hand with money still owed, with who closed them, why, how much and when. It needs the same access as the
 * reports. The amount is what the restaurant gave up, not a sale, and is not added to any sales figure. Practice tables are left out.
 */
export const getUnpaidClosuresReport = defineService(
  "reports.getUnpaidClosuresReport",
  async (ctx: TenantContext, filter: ReportFilter = {}): Promise<UnpaidClosuresReport> => {
    if (!can(ctx, "reports.view", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have access to view reports.");
    }
    assertReportRange(filter);

    const found = await forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      // A close has a time, not a business date. Fetch a window wide enough for every outlet's days, then keep the ones whose
      // business date is in range, as the adjustments report does (issue #47).
      const conditions: SQL[] = [
        eq(tableSessions.status, "closed"),
        gt(tableSessions.unpaidPaise, 0),
        excludeTestRows(tableSessions.isTest),
      ];
      if (filter.branchId) conditions.push(eq(tableSessions.branchId, filter.branchId));
      if (filter.from) {
        conditions.push(gte(tableSessions.closedAt, new Date(Date.parse(`${filter.from}T00:00:00Z`) - 2 * DAY_MS)));
      }
      if (filter.to) {
        conditions.push(lte(tableSessions.closedAt, new Date(Date.parse(`${filter.to}T00:00:00Z`) + 3 * DAY_MS)));
      }

      const candidates = await tx
        .select({
          sessionId: tableSessions.id,
          branchId: tableSessions.branchId,
          tableLabel: tables.label,
          closeNote: tableSessions.closeNote,
          closedBy: tableSessions.closedBy,
          closedAt: tableSessions.closedAt,
          unpaidPaise: tableSessions.unpaidPaise,
        })
        .from(tableSessions)
        .innerJoin(tables, eq(tables.id, tableSessions.tableId))
        .where(and(...conditions));

      const clocks = new Map<string, { timezone: string; cutoff: string }>();
      for (const branchId of new Set(candidates.map((r) => r.branchId))) {
        const details = await getBranchDetails(tx, branchId);
        clocks.set(branchId, {
          timezone: details?.timezone ?? DEFAULT_TIMEZONE,
          cutoff: details?.businessDayCutoff ?? DEFAULT_CUTOFF,
        });
      }
      return candidates.filter((r) => {
        if (!r.closedAt) return false;
        const clock = clocks.get(r.branchId)!;
        const day = businessDateAt(r.closedAt, clock.timezone, clock.cutoff);
        return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
      });
    });

    const names = await getUsersByIds(found.flatMap((r) => (r.closedBy ? [r.closedBy] : [])));
    const rows = found
      .map((r): UnpaidClosureRow => {
        const { reason, note } = splitCloseNote(r.closeNote);
        return {
          sessionId: r.sessionId,
          tableLabel: r.tableLabel,
          closedByName: (r.closedBy ? names.get(r.closedBy)?.name : null) ?? "Unknown",
          reason,
          note,
          unpaidPaise: r.unpaidPaise,
          closedAt: r.closedAt!.toISOString(),
        };
      })
      .sort((a, b) => b.closedAt.localeCompare(a.closedAt));

    return { count: rows.length, totalPaise: rows.reduce((sum, r) => sum + r.unpaidPaise, 0), rows };
  },
);

type DailyCloseRow = typeof dailyCloses.$inferSelect;

function viewOfClose(existing: DailyCloseRow, branchId: string, businessDate: string): DailyCloseView {
  return {
    id: existing.id,
    branchId,
    businessDate,
    isClosed: existing.status === "closed",
    status: existing.status as "closed" | "reopened",
    totalBillsCount: existing.totalBillsCount,
    totalBilledPaise: existing.totalBilledPaise,
    netSalesPaise: existing.netSalesPaise,
    taxesPaise: existing.taxesPaise,
    serviceChargePaise: existing.serviceChargePaise,
    discountsPaise: existing.discountsPaise,
    roundOffPaise: existing.roundOffPaise,
    writtenOffPaise: existing.writtenOffPaise,
    expectedCashPaise: existing.expectedCashPaise,
    countedCashPaise: existing.countedCashPaise,
    variancePaise: existing.variancePaise,
    byMethod: existing.byMethod,
    openSessionsCount: existing.openSessionsCount,
    unsettledPaise: existing.unsettledPaise,
    notes: existing.notes,
    closedById: existing.closedById,
    closedAt: existing.closedAt.toISOString(),
    reopenedById: existing.reopenedById,
    reopenedAt: existing.reopenedAt ? existing.reopenedAt.toISOString() : null,
    reopenReason: existing.reopenReason,
  };
}

/**
 * The figures of one business day as they stand now, worked out inside the caller's transaction. Sales are bills paid in full on
 * that business date. Cash is every cash payment taken on that date less every cash refund paid out on that date, whatever day
 * the payment was on (issue #47). Practice orders are left out (issue #49). `unsettledOrdersCount` counts orders on open tables
 * that nobody has paid for yet, which stop the day from being closed.
 */
async function computeLiveDayTx(
  tx: Tx,
  branchId: string,
  businessDate: string,
): Promise<{ view: DailyCloseView; unsettledOrdersCount: number }> {
  const day = { branchId, from: businessDate, to: businessDate };

  const dateBills = await tx
    .select()
    .from(bills)
    .where(and(...paidBillConditions(day)));

  const totalBillsCount = dateBills.length;
  let totalBilledPaise = 0;
  let netSalesPaise = 0;
  let taxesPaise = 0;
  let serviceChargePaise = 0;
  let discountsPaise = 0;
  let roundOffPaise = 0;
  let writtenOffPaise = 0;

  for (const b of dateBills) {
    totalBilledPaise += b.totalPaise;
    netSalesPaise += billNetSalesPaise(b);
    taxesPaise += b.taxTotalPaise;
    serviceChargePaise += b.serviceChargePaise;
    discountsPaise += b.discountPaise;
    roundOffPaise += b.roundOffPaise;
    writtenOffPaise += b.writtenOffPaise;
  }

  const datePayments = await tx
    .select()
    .from(payments)
    .where(and(...moneyConditions(payments, day)));

  const byMethod: Record<string, TenderSummaryItem> = {};
  let expectedCashPaise = 0;

  for (const p of datePayments) {
    const item = byMethod[p.method] ?? { count: 0, amountPaise: 0 };
    item.count += 1;
    item.amountPaise += p.amountPaise;
    byMethod[p.method] = item;
    if (p.method === "cash") {
      expectedCashPaise += p.amountPaise;
    }
  }

  // A cash refund comes out of today's drawer, even when the payment it refunds was taken on another day.
  const dateRefunds = await tx
    .select({ amountPaise: refunds.amountPaise, paymentId: refunds.paymentId })
    .from(refunds)
    .where(and(...moneyConditions(refunds, day)));

  const refundedPaymentIds = [...new Set(dateRefunds.map((r) => r.paymentId).filter((id): id is string => Boolean(id)))];
  const refundedPayments =
    refundedPaymentIds.length > 0
      ? await tx
          .select({ id: payments.id, method: payments.method })
          .from(payments)
          .where(inArray(payments.id, refundedPaymentIds))
      : [];
  const cashPaymentIds = new Set(refundedPayments.filter((p) => p.method === "cash").map((p) => p.id));

  let cashRefundsPaise = 0;
  for (const r of dateRefunds) {
    if (r.paymentId && cashPaymentIds.has(r.paymentId)) {
      cashRefundsPaise += r.amountPaise;
    }
  }

  // Not clamped at zero: a day that pays out more cash than it takes in has a negative expected cash, and the drawer should be
  // short by that much.
  expectedCashPaise -= cashRefundsPaise;
  if (cashRefundsPaise > 0) {
    const cash = byMethod["cash"] ?? { count: 0, amountPaise: 0 };
    cash.amountPaise -= cashRefundsPaise;
    byMethod["cash"] = cash;
  }

  // Open tables and the food on them that nobody has paid for. Practice tables do not count.
  const openSessions = await tx
    .select({ id: tableSessions.id })
    .from(tableSessions)
    .where(
      and(eq(tableSessions.branchId, branchId), isNull(tableSessions.closedAt), excludeTestRows(tableSessions.isTest)),
    );

  const openSessionsCount = openSessions.length;
  let unsettledPaise = 0;
  let unsettledOrdersCount = 0;

  if (openSessionsCount > 0) {
    const openOrders = await tx
      .select({ totalPaise: orders.totalPaise, status: orders.status })
      .from(orders)
      .where(
        and(
          inArray(
            orders.tableSessionId,
            openSessions.map((s) => s.id),
          ),
          inArray(orders.status, ["pending_confirmation", "confirmed", "in_preparation", "ready", "served"]),
          lte(orders.businessDate, businessDate),
          excludeTestRows(orders.isTest),
        ),
      );
    unsettledOrdersCount = openOrders.length;
    unsettledPaise = openOrders
      .filter((o) => o.status !== "pending_confirmation")
      .reduce((sum, o) => sum + o.totalPaise, 0);
  }

  return {
    unsettledOrdersCount,
    view: {
      branchId,
      businessDate,
      isClosed: false,
      status: "open",
      totalBillsCount,
      totalBilledPaise,
      netSalesPaise,
      taxesPaise,
      serviceChargePaise,
      discountsPaise,
      roundOffPaise,
      writtenOffPaise,
      expectedCashPaise,
      countedCashPaise: null,
      variancePaise: null,
      byMethod,
      openSessionsCount,
      unsettledPaise,
      notes: null,
      closedById: null,
      closedAt: null,
      reopenedById: null,
      reopenedAt: null,
      reopenReason: null,
    },
  };
}

/** The saved close of a day if there is one, otherwise the day as it stands now. */
async function loadDailyCloseTx(
  tx: Tx,
  branchId: string,
  businessDate: string,
): Promise<{ view: DailyCloseView; unsettledOrdersCount: number }> {
  const [existing] = await tx
    .select()
    .from(dailyCloses)
    .where(and(eq(dailyCloses.branchId, branchId), eq(dailyCloses.businessDate, businessDate)))
    .limit(1);

  // A day that is closed is a signed-off snapshot. A day that was reopened is worked out afresh, so the figures include what
  // was fixed, but it keeps the row so it can be closed again.
  if (existing && existing.status === "closed") {
    return { view: viewOfClose(existing, branchId, businessDate), unsettledOrdersCount: 0 };
  }
  const live = await computeLiveDayTx(tx, branchId, businessDate);
  if (existing) {
    live.view = {
      ...live.view,
      id: existing.id,
      status: "reopened",
      reopenedById: existing.reopenedById,
      reopenedAt: existing.reopenedAt ? existing.reopenedAt.toISOString() : null,
      reopenReason: existing.reopenReason,
    };
  }
  return live;
}

/**
 * 7.2: Fetches current status or preview of a business day for daily close.
 */
export const getDailyCloseStatus = defineService(
  "reports.getDailyCloseStatus",
  async (ctx: TenantContext, branchId: string, businessDate: string): Promise<DailyCloseView> => {
    if (!can(ctx, "reports.view", { branchId }) && !can(ctx, "billing.view", { branchId })) {
      throw AppError.forbidden("You do not have permission to view daily close.");
    }
    assertBusinessDate(businessDate);

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, branchId);
      return (await loadDailyCloseTx(tx, branchId, businessDate)).view;
    });
  },
);

export type CloseDayInput = {
  branchId: string;
  businessDate: string;
  countedCashPaise: number;
  notes?: string;
};

/**
 * 7.2: Formally closes a business day with counted cash reconciliation (Tech_7.2.1, PRD_7.2).
 *
 * Decisions (issue #48, braindump A-series): a day cannot be closed while a table still has orders nobody has paid for, so
 * nothing that belongs to the day is left to land after it; the date must be a real date that is not in the future; and once
 * closed, the day takes no payment or refund until an Administrator reopens it.
 */
export const closeDay = defineService(
  "reports.closeDay",
  async (ctx: TenantContext, input: CloseDayInput) => {
    if (!can(ctx, "billing.manage", { branchId: input.branchId })) {
      throw AppError.forbidden("You do not have permission to close the business day.");
    }

    assertBusinessDate(input.businessDate);

    if (!Number.isInteger(input.countedCashPaise) || input.countedCashPaise < 0) {
      throw AppError.validation("Counted cash must be a whole number of paise, zero or more.", {
        countedCashPaise: ["Enter a valid cash amount."],
      });
    }

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, input.branchId);

      const today = await currentBusinessDate(tx, input.branchId);
      if (input.businessDate > today) {
        throw AppError.validation("You cannot close a day that has not started yet.", {
          businessDate: [`Choose ${today} or an earlier date.`],
        });
      }

      // Wait for any payment or refund being recorded on this day, then keep new ones out until this close is written.
      await lockBusinessDay(tx, input.branchId, input.businessDate);

      const { view: live, unsettledOrdersCount } = await loadDailyCloseTx(tx, input.branchId, input.businessDate);
      if (live.isClosed) {
        throw AppError.rule("This business day is already closed.");
      }
      if (unsettledOrdersCount > 0) {
        throw AppError.rule(
          `${unsettledOrdersCount} ${unsettledOrdersCount === 1 ? "order is" : "orders are"} still open on a table. Collect payment or cancel ${unsettledOrdersCount === 1 ? "it" : "them"} before closing the day.`,
          { unsettledOrdersCount },
        );
      }

      const variancePaise = input.countedCashPaise - live.expectedCashPaise;
      const now = new Date();

      let closeRecord;
      if (live.id) {
        const [updated] = await tx
          .update(dailyCloses)
          .set({
            status: "closed",
            totalBillsCount: live.totalBillsCount,
            totalBilledPaise: live.totalBilledPaise,
            grossSalesPaise: live.netSalesPaise + live.discountsPaise,
            discountsPaise: live.discountsPaise,
            netSalesPaise: live.netSalesPaise,
            taxesPaise: live.taxesPaise,
            serviceChargePaise: live.serviceChargePaise,
            roundOffPaise: live.roundOffPaise,
            writtenOffPaise: live.writtenOffPaise,
            expectedCashPaise: live.expectedCashPaise,
            countedCashPaise: input.countedCashPaise,
            variancePaise,
            byMethod: live.byMethod,
            openSessionsCount: live.openSessionsCount,
            unsettledPaise: live.unsettledPaise,
            notes: input.notes?.trim() || null,
            closedById: ctx.userId ?? ctx.orgId,
            closedAt: now,
            reopenedById: null,
            reopenedAt: null,
            reopenReason: null,
            updatedAt: now,
          })
          .where(eq(dailyCloses.id, live.id))
          .returning();
        closeRecord = updated;
      } else {
        const [inserted] = await tx
          .insert(dailyCloses)
          .values({
            organizationId: ctx.orgId,
            branchId: input.branchId,
            businessDate: input.businessDate,
            status: "closed",
            totalBillsCount: live.totalBillsCount,
            totalBilledPaise: live.totalBilledPaise,
            grossSalesPaise: live.netSalesPaise + live.discountsPaise,
            discountsPaise: live.discountsPaise,
            netSalesPaise: live.netSalesPaise,
            taxesPaise: live.taxesPaise,
            serviceChargePaise: live.serviceChargePaise,
            roundOffPaise: live.roundOffPaise,
            writtenOffPaise: live.writtenOffPaise,
            expectedCashPaise: live.expectedCashPaise,
            countedCashPaise: input.countedCashPaise,
            variancePaise,
            byMethod: live.byMethod,
            openSessionsCount: live.openSessionsCount,
            unsettledPaise: live.unsettledPaise,
            notes: input.notes?.trim() || null,
            closedById: ctx.userId ?? ctx.orgId,
            closedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        closeRecord = inserted;
      }

      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: input.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "daily_close.closed",
        entity: { type: "daily_close", id: closeRecord!.id },
        after: {
          businessDate: input.businessDate,
          expectedCashPaise: live.expectedCashPaise,
          countedCashPaise: input.countedCashPaise,
          variancePaise,
          totalBilledPaise: live.totalBilledPaise,
        },
      });

      await emitEvent(tx, {
        organizationId: ctx.orgId,
        branchId: input.branchId,
        type: "daily_close.closed",
        aggregateType: "daily_close",
        aggregateId: closeRecord!.id,
        payload: {
          businessDate: input.businessDate,
          netSalesPaise: live.netSalesPaise,
          totalBilledPaise: live.totalBilledPaise,
          expectedCashPaise: live.expectedCashPaise,
          countedCashPaise: input.countedCashPaise,
          variancePaise,
          openSessionsCount: live.openSessionsCount,
        },
      });

      return {
        success: true,
        closeId: closeRecord!.id,
        businessDate: input.businessDate,
        expectedCashPaise: live.expectedCashPaise,
        countedCashPaise: input.countedCashPaise,
        variancePaise,
      };
    });
  },
);

export type ReopenDayInput = {
  branchId: string;
  businessDate: string;
  reason: string;
};

/**
 * 7.2: Reopens a closed business day with manager/admin reason (Tech_7.2.2).
 */
export const reopenDay = defineService(
  "reports.reopenDay",
  async (ctx: TenantContext, input: ReopenDayInput) => {
    if (ctx.kind !== "admin") {
      throw AppError.forbidden("Only Administrators can reopen a closed business day.");
    }

    if (!input.reason?.trim() || input.reason.trim().length < 5) {
      throw AppError.validation("Provide a valid reason for reopening (at least 5 characters).", {
        reason: ["Reason is required."],
      });
    }

    assertBusinessDate(input.businessDate);

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, input.branchId);
      await lockBusinessDay(tx, input.branchId, input.businessDate);

      const [existing] = await tx
        .select()
        .from(dailyCloses)
        .where(
          and(
            eq(dailyCloses.branchId, input.branchId),
            eq(dailyCloses.businessDate, input.businessDate),
          ),
        )
        .limit(1);

      if (!existing || existing.status !== "closed") {
        throw AppError.rule("This business day is not currently closed.");
      }

      const now = new Date();
      const [updated] = await tx
        .update(dailyCloses)
        .set({
          status: "reopened",
          reopenedById: ctx.userId ?? ctx.orgId,
          reopenedAt: now,
          reopenReason: input.reason.trim(),
          updatedAt: now,
        })
        .where(eq(dailyCloses.id, existing.id))
        .returning();

      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: input.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "daily_close.reopened",
        entity: { type: "daily_close", id: existing.id },
        after: {
          businessDate: input.businessDate,
          reopenReason: input.reason.trim(),
        },
      });

      await emitEvent(tx, {
        organizationId: ctx.orgId,
        branchId: input.branchId,
        type: "daily_close.reopened",
        aggregateType: "daily_close",
        aggregateId: existing.id,
        payload: {
          businessDate: input.businessDate,
          reopenReason: input.reason.trim(),
        },
      });

      return {
        success: true,
        closeId: updated!.id,
        businessDate: input.businessDate,
        status: "reopened",
      };
    });
  },
);
