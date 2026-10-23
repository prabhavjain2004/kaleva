import { and, eq, gte, inArray, isNull, lte, not } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { bills, billLines, billAdjustments, payments, refunds } from "@/modules/billing";
import { orders, orderLines, tableSessions } from "@/modules/orders/schema";
import { menuCategories, menuItems } from "@/modules/menu/schema";
import { dailyCloses, type TenderSummaryItem } from "./schema";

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

function formatIsoDate(d: Date): string {
  return d.toISOString().split("T")[0]!;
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

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) {
        await assertBranchVisible(tx, filter.branchId);
      }

      const conditions = [not(eq(bills.status, "void"))];
      if (filter.branchId) {
        conditions.push(eq(bills.branchId, filter.branchId));
      }
      if (filter.from) {
        const fromDate = new Date(`${filter.from}T00:00:00Z`);
        conditions.push(gte(bills.createdAt, fromDate));
      }
      if (filter.to) {
        const toDate = new Date(`${filter.to}T23:59:59.999Z`);
        conditions.push(lte(bills.createdAt, toDate));
      }

      const matchBills = await tx
        .select()
        .from(bills)
        .where(and(...conditions));

      const totalBillsCount = matchBills.length;
      let totalBilledPaise = 0;
      let grossSalesPaise = 0;
      let discountsPaise = 0;
      let netSalesPaise = 0;
      let taxesPaise = 0;
      let serviceChargePaise = 0;
      let roundOffPaise = 0;
      let collectedPaise = 0;
      let refundedPaise = 0;
      let outstandingPaise = 0;

      const dailyMap = new Map<
        string,
        { totalBilledPaise: number; netSalesPaise: number; billsCount: number; collectedPaise: number }
      >();

      for (const b of matchBills) {
        totalBilledPaise += b.totalPaise;
        subtotalAdd: {
          grossSalesPaise += b.subtotalPaise;
          discountsPaise += b.discountPaise;
          netSalesPaise += Math.max(0, b.subtotalPaise - b.discountPaise);
          taxesPaise += b.taxTotalPaise;
          serviceChargePaise += b.serviceChargePaise;
          roundOffPaise += b.roundOffPaise;
          collectedPaise += b.paidPaise;
          refundedPaise += b.refundedPaise;
          if (b.status !== "paid") {
            outstandingPaise += b.duePaise;
          }
        }

        const dateKey = formatIsoDate(b.createdAt);
        const dayStat = dailyMap.get(dateKey) ?? {
          totalBilledPaise: 0,
          netSalesPaise: 0,
          billsCount: 0,
          collectedPaise: 0,
        };
        dayStat.totalBilledPaise += b.totalPaise;
        dayStat.netSalesPaise += Math.max(0, b.subtotalPaise - b.discountPaise);
        dayStat.billsCount += 1;
        dayStat.collectedPaise += b.paidPaise;
        dailyMap.set(dateKey, dayStat);
      }

      const netCollectedPaise = Math.max(0, collectedPaise - refundedPaise);
      const aovPaise = totalBillsCount > 0 ? Math.round(totalBilledPaise / totalBillsCount) : 0;

      const dailyTrend = Array.from(dailyMap.entries())
        .map(([date, val]) => ({
          date,
          totalBilledPaise: val.totalBilledPaise,
          netSalesPaise: val.netSalesPaise,
          billsCount: val.billsCount,
          collectedPaise: val.collectedPaise,
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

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

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      const billConditions = [not(eq(bills.status, "void"))];
      if (filter.branchId) billConditions.push(eq(bills.branchId, filter.branchId));
      if (filter.from) billConditions.push(gte(bills.createdAt, new Date(`${filter.from}T00:00:00Z`)));
      if (filter.to) billConditions.push(lte(bills.createdAt, new Date(`${filter.to}T23:59:59.999Z`)));

      const matchBills = await tx.select({ id: bills.id }).from(bills).where(and(...billConditions));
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

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      const payConditions = [];
      if (filter.branchId) payConditions.push(eq(payments.branchId, filter.branchId));
      if (filter.from) payConditions.push(gte(payments.createdAt, new Date(`${filter.from}T00:00:00Z`)));
      if (filter.to) payConditions.push(lte(payments.createdAt, new Date(`${filter.to}T23:59:59.999Z`)));

      const rows = await tx
        .select()
        .from(payments)
        .where(payConditions.length > 0 ? and(...payConditions) : undefined);

      const methodMap = new Map<string, { count: number; amountPaise: number }>();
      let totalCollectedPaise = 0;

      for (const p of rows) {
        const m = methodMap.get(p.method) ?? { count: 0, amountPaise: 0 };
        m.count += 1;
        m.amountPaise += p.amountPaise;
        totalCollectedPaise += p.amountPaise;
        methodMap.set(p.method, m);
      }

      const refConditions = [];
      if (filter.branchId) refConditions.push(eq(refunds.branchId, filter.branchId));
      if (filter.from) refConditions.push(gte(refunds.createdAt, new Date(`${filter.from}T00:00:00Z`)));
      if (filter.to) refConditions.push(lte(refunds.createdAt, new Date(`${filter.to}T23:59:59.999Z`)));

      const refRows = await tx
        .select()
        .from(refunds)
        .where(refConditions.length > 0 ? and(...refConditions) : undefined);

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

    return forTenant(ctx, async (tx: Tx) => {
      if (filter.branchId) await assertBranchVisible(tx, filter.branchId);

      const adjConditions = [];
      if (filter.branchId) adjConditions.push(eq(billAdjustments.branchId, filter.branchId));
      if (filter.from) adjConditions.push(gte(billAdjustments.createdAt, new Date(`${filter.from}T00:00:00Z`)));
      if (filter.to) adjConditions.push(lte(billAdjustments.createdAt, new Date(`${filter.to}T23:59:59.999Z`)));

      const rows = await tx
        .select()
        .from(billAdjustments)
        .where(adjConditions.length > 0 ? and(...adjConditions) : undefined);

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

/**
 * 7.2: Fetches current status or preview of a business day for daily close.
 */
export const getDailyCloseStatus = defineService(
  "reports.getDailyCloseStatus",
  async (ctx: TenantContext, branchId: string, businessDate: string): Promise<DailyCloseView> => {
    if (!can(ctx, "reports.view", { branchId }) && !can(ctx, "billing.view", { branchId })) {
      throw AppError.forbidden("You do not have permission to view daily close.");
    }

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, branchId);

      // Check if already closed
      const [existing] = await tx
        .select()
        .from(dailyCloses)
        .where(and(eq(dailyCloses.branchId, branchId), eq(dailyCloses.businessDate, businessDate)))
        .limit(1);

      if (existing) {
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

      // Compute live state for this business date
      const fromDate = new Date(`${businessDate}T00:00:00Z`);
      const toDate = new Date(`${businessDate}T23:59:59.999Z`);

      const dateBills = await tx
        .select()
        .from(bills)
        .where(
          and(
            eq(bills.branchId, branchId),
            gte(bills.createdAt, fromDate),
            lte(bills.createdAt, toDate),
            not(eq(bills.status, "void")),
          ),
        );

      const totalBillsCount = dateBills.length;
      let totalBilledPaise = 0;
      let netSalesPaise = 0;
      let taxesPaise = 0;
      let serviceChargePaise = 0;
      let discountsPaise = 0;
      let roundOffPaise = 0;

      for (const b of dateBills) {
        totalBilledPaise += b.totalPaise;
        netSalesPaise += Math.max(0, b.subtotalPaise - b.discountPaise);
        taxesPaise += b.taxTotalPaise;
        serviceChargePaise += b.serviceChargePaise;
        discountsPaise += b.discountPaise;
        roundOffPaise += b.roundOffPaise;
      }

      const datePayments = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.branchId, branchId),
            gte(payments.createdAt, fromDate),
            lte(payments.createdAt, toDate),
          ),
        );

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

      // Subtract cash refunds from expected cash
      const dateRefunds = await tx
        .select({ id: refunds.id, amountPaise: refunds.amountPaise, paymentId: refunds.paymentId })
        .from(refunds)
        .where(
          and(
            eq(refunds.branchId, branchId),
            gte(refunds.createdAt, fromDate),
            lte(refunds.createdAt, toDate),
          ),
        );

      const cashPaymentIds = new Set(
        datePayments.filter((p) => p.method === "cash").map((p) => p.id),
      );
      let cashRefundsPaise = 0;
      for (const r of dateRefunds) {
        if (r.paymentId && cashPaymentIds.has(r.paymentId)) {
          cashRefundsPaise += r.amountPaise;
        }
      }

      expectedCashPaise = Math.max(0, expectedCashPaise - cashRefundsPaise);
      if (byMethod["cash"] && cashRefundsPaise > 0) {
        byMethod["cash"].amountPaise = Math.max(0, byMethod["cash"].amountPaise - cashRefundsPaise);
      }

      // Check open sessions and unsettled orders
      const openSessions = await tx
        .select()
        .from(tableSessions)
        .where(and(eq(tableSessions.branchId, branchId), isNull(tableSessions.closedAt)));

      const openSessionsCount = openSessions.length;
      let unsettledPaise = 0;

      if (openSessionsCount > 0) {
        const openSessionIds = openSessions.map((s) => s.id);
        const openOrders = await tx
          .select({ totalPaise: orders.totalPaise })
          .from(orders)
          .where(
            and(
              inArray(orders.tableSessionId, openSessionIds),
              inArray(orders.status, ["confirmed", "in_preparation", "ready", "served"]),
            ),
          );
        unsettledPaise = openOrders.reduce((sum, o) => sum + o.totalPaise, 0);
      }

      return {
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
      };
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
 */
export const closeDay = defineService(
  "reports.closeDay",
  async (ctx: TenantContext, input: CloseDayInput) => {
    if (!can(ctx, "billing.manage", { branchId: input.branchId })) {
      throw AppError.forbidden("You do not have permission to close the business day.");
    }

    if (input.countedCashPaise < 0) {
      throw AppError.validation("Counted cash cannot be negative.", {
        countedCashPaise: ["Enter a valid cash amount."],
      });
    }

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, input.branchId);

      const live = await getDailyCloseStatus(ctx, input.branchId, input.businessDate);
      if (live.isClosed) {
        throw AppError.rule("This business day is already closed.");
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

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, input.branchId);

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
