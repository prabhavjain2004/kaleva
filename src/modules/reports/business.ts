import { and, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { defineService } from "@/lib/http/pipeline";
import { businessDate } from "@/lib/time";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { getOutletOpenStates, listOutlets } from "@/modules/outlets";
import { orders, tableSessions } from "@/modules/orders/schema";
import { getBranchSettingsValues } from "@/modules/tenancy";
import { getDiscountsAndVoidsReport, getOverviewReport } from "./service";
import { dailyCloses } from "./schema";

/**
 * The Business view (braindump chains, issue 36): today at every outlet the person can see reports for, on one screen.
 * It only reads. The numbers come from the same report services the Reports screen uses, one outlet at a time, so the
 * business total is exactly the sum of the outlet rows. An outlet is included only when the person holds `reports.view`
 * for it, so an area manager sees their own outlets and nobody sees an outlet they cannot reach.
 */

/** Discounts and comps above this share of what the outlet would have sold are worth a look. */
export const HEAVY_DISCOUNT_PERCENT = 15;
/** This many voids in a day at one outlet is worth a look. */
export const MANY_VOIDS = 3;

export type ExceptionKind = "heavy_discounts" | "many_voids" | "day_not_closed" | "long_open_tables" | "late_orders";

export type BusinessException = {
  kind: ExceptionKind;
  branchId: string;
  outletName: string;
  /** One plain sentence, ready to show. */
  message: string;
};

export type OutletToday = {
  branchId: string;
  name: string;
  businessDate: string;
  /** Whether guests can order right now (opening hours, special hours and the Open now switch). */
  open: boolean;
  billsCount: number;
  netSalesPaise: number;
  totalBilledPaise: number;
  aovPaise: number;
  /** Orders still waiting for staff to confirm them after the time the outlet allows. */
  lateOrders: number;
  /** Table sessions open longer than the outlet's own alert time. */
  longOpenTables: number;
  exceptions: BusinessException[];
};

export type BusinessView = {
  outlets: OutletToday[];
  totals: {
    billsCount: number;
    netSalesPaise: number;
    totalBilledPaise: number;
    aovPaise: number;
    lateOrders: number;
    openOutlets: number;
  };
  exceptions: BusinessException[];
};

function previousDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const getBusinessView = defineService(
  "reports.getBusinessView",
  async (ctx: TenantContext, now: Date = new Date()): Promise<BusinessView> => {
    const reachable = (await listOutlets(ctx)).filter(
      (o) => o.status === "active" && can(ctx, "reports.view", { branchId: o.id }),
    );
    if (reachable.length === 0) {
      return {
        outlets: [],
        totals: { billsCount: 0, netSalesPaise: 0, totalBilledPaise: 0, aovPaise: 0, lateOrders: 0, openOutlets: 0 },
        exceptions: [],
      };
    }
    const ids = reachable.map((o) => o.id);
    const openStates = await getOutletOpenStates(ctx, ids);

    // Live counts for every outlet in two queries; the money comes from the report services below.
    const live = await forTenant(ctx, async (tx) => {
      const late = await tx
        .select({ branchId: orders.branchId, n: sql<number>`count(*)::int` })
        .from(orders)
        .where(
          and(
            inArray(orders.branchId, ids),
            eq(orders.status, "pending_confirmation"),
            sql`${orders.placedAt} + (${orders.confirmationTimeoutMinutes} * interval '1 minute') <= ${now.toISOString()}::timestamptz`,
          ),
        )
        .groupBy(orders.branchId);
      const settings = new Map<string, number>();
      for (const id of ids) {
        const s = await getBranchSettingsValues(tx, id);
        settings.set(id, s?.staleSessionAlertHours ?? 4);
      }
      const longOpen = new Map<string, number>();
      for (const id of ids) {
        const hours = settings.get(id) ?? 4;
        const [row] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(tableSessions)
          .where(
            and(
              eq(tableSessions.branchId, id),
              ne(tableSessions.status, "closed"),
              sql`not ${tableSessions.solo}`,
              lt(tableSessions.openedAt, new Date(now.getTime() - hours * 3_600_000)),
            ),
          );
        longOpen.set(id, row?.n ?? 0);
      }
      return { late: new Map(late.map((r) => [r.branchId, r.n])), longOpen };
    });

    const rows: OutletToday[] = [];
    for (const outlet of reachable) {
      const today = businessDate(now, outlet.timezone, outlet.businessDayCutoff);
      const yesterday = previousDate(today);
      const [sales, adjustments, yesterdaySales, yesterdayClose] = await Promise.all([
        getOverviewReport(ctx, { branchId: outlet.id, from: today, to: today }),
        getDiscountsAndVoidsReport(ctx, { branchId: outlet.id, from: today, to: today }),
        getOverviewReport(ctx, { branchId: outlet.id, from: yesterday, to: yesterday }),
        forTenant(ctx, async (tx) => {
          const [row] = await tx
            .select({ status: dailyCloses.status })
            .from(dailyCloses)
            .where(and(eq(dailyCloses.branchId, outlet.id), eq(dailyCloses.businessDate, yesterday)))
            .limit(1);
          return row?.status ?? null;
        }),
      ]);

      const lateOrders = live.late.get(outlet.id) ?? 0;
      const longOpenTables = live.longOpen.get(outlet.id) ?? 0;
      const exceptions: BusinessException[] = [];
      const add = (kind: ExceptionKind, message: string) =>
        exceptions.push({ kind, branchId: outlet.id, outletName: outlet.name, message });

      const s = adjustments.summary;
      const discounted = s.percentDiscountsPaise + s.amountDiscountsPaise + s.compsPaise;
      const wouldHaveSold = sales.netSalesPaise + discounted;
      if (discounted > 0 && wouldHaveSold > 0 && (discounted * 100) / wouldHaveSold >= HEAVY_DISCOUNT_PERCENT) {
        add("heavy_discounts", `Discounts and comps are ${Math.round((discounted * 100) / wouldHaveSold)}% of sales today.`);
      }
      if (s.voidsCount >= MANY_VOIDS) add("many_voids", `${s.voidsCount} voids today.`);
      if (yesterdaySales.totalBillsCount > 0 && yesterdayClose !== "closed") {
        add("day_not_closed", "Yesterday has not been closed.");
      }
      if (longOpenTables > 0) {
        add("long_open_tables", `${longOpenTables} ${longOpenTables === 1 ? "table has" : "tables have"} been open a long time.`);
      }
      if (lateOrders > 0) {
        add("late_orders", `${lateOrders} ${lateOrders === 1 ? "order is" : "orders are"} waiting to be confirmed for too long.`);
      }

      rows.push({
        branchId: outlet.id,
        name: outlet.name,
        businessDate: today,
        open: openStates[outlet.id] ?? false,
        billsCount: sales.totalBillsCount,
        netSalesPaise: sales.netSalesPaise,
        totalBilledPaise: sales.totalBilledPaise,
        aovPaise: sales.aovPaise,
        lateOrders,
        longOpenTables,
        exceptions,
      });
    }

    const billsCount = rows.reduce((n, r) => n + r.billsCount, 0);
    const totalBilledPaise = rows.reduce((n, r) => n + r.totalBilledPaise, 0);
    return {
      outlets: rows,
      totals: {
        billsCount,
        netSalesPaise: rows.reduce((n, r) => n + r.netSalesPaise, 0),
        totalBilledPaise,
        aovPaise: billsCount > 0 ? Math.round(totalBilledPaise / billsCount) : 0,
        lateOrders: rows.reduce((n, r) => n + r.lateOrders, 0),
        openOutlets: rows.filter((r) => r.open).length,
      },
      exceptions: rows.flatMap((r) => r.exceptions),
    };
  },
);
