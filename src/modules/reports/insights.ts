import { and, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { excludeTestRows } from "@/lib/db/test-flag";
import { defineService } from "@/lib/http/pipeline";
import { addDays, businessDate, zonedParts } from "@/lib/time";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { listOutlets } from "@/modules/outlets";
import { orders, tableSessions } from "@/modules/orders/schema";
import { getBusinessView, type BusinessException } from "./business";
import { datesInRange, percentChange, resolvePeriod, type ResolvedPeriod } from "./insights-period";
import { getItemPerformanceReport, getOverviewReport, getPaymentMethodsReport } from "./service";

/**
 * The stakeholder overview (braindump A140): sales, orders and what is happening now across the outlets a person looks over,
 * for any window, compared with the window before it. It only reads. Money comes from the same report services as the Reports
 * screen, one outlet at a time, so every total is exactly the sum of the outlet rows. An outlet is included only when the
 * person holds both `business.view` and `reports.view` for it (an Admin holds both everywhere).
 */

const TOP_ITEMS = 8;

export type OutletInsight = {
  branchId: string;
  name: string;
  netSalesPaise: number;
  totalBilledPaise: number;
  billsCount: number;
  aovPaise: number;
  ordersPlaced: number;
  ordersServed: number;
  ordersCancelled: number;
  previous: { netSalesPaise: number; billsCount: number; ordersPlaced: number };
};

export type InsightsDay = {
  date: string;
  salesPaise: number;
  bills: number;
  orders: number;
  byOutlet: Record<string, { salesPaise: number; orders: number }>;
};

export type LiveOutlet = {
  branchId: string;
  name: string;
  /** Whether guests can order right now. */
  open: boolean;
  /** Orders waiting for staff to confirm them. */
  waiting: number;
  /** Orders confirmed or being cooked. */
  cooking: number;
  ready: number;
  tablesInUse: number;
};

export type InsightsTotals = {
  netSalesPaise: number;
  billsCount: number;
  aovPaise: number;
  ordersPlaced: number;
  ordersServed: number;
  ordersCancelled: number;
};

export type BusinessInsights = {
  period: ResolvedPeriod;
  /** Every outlet the person may look at, for the outlet filter, whether or not it is picked. */
  available: { branchId: string; name: string }[];
  outlets: OutletInsight[];
  totals: InsightsTotals;
  previousTotals: InsightsTotals;
  /** Whole-percent change against the window before, null when that window had nothing to compare with. */
  changes: Record<keyof InsightsTotals, number | null>;
  /** One entry per business date in the window, oldest first, empty days included. */
  daily: InsightsDay[];
  /** Orders placed per local hour of the day, 24 entries. */
  hourly: { hour: number; orders: number }[];
  topItems: { name: string; quantity: number; netPaise: number }[];
  payments: { method: string; amountPaise: number; count: number; sharePercent: number }[];
  live: LiveOutlet[];
  exceptions: BusinessException[];
};

const SERVED = new Set(["served", "settled"]);
const NOT_HAPPENED = new Set(["rejected", "cancelled"]);

function emptyTotals(): InsightsTotals {
  return {
    netSalesPaise: 0,
    billsCount: 0,
    aovPaise: 0,
    ordersPlaced: 0,
    ordersServed: 0,
    ordersCancelled: 0,
  };
}

export const getBusinessInsights = defineService(
  "reports.getBusinessInsights",
  async (
    ctx: TenantContext,
    filter: { preset?: string; from?: string; to?: string; branchIds?: string[] } = {},
    now: Date = new Date(),
  ): Promise<BusinessInsights> => {
    const reachable = (await listOutlets(ctx)).filter(
      (o) =>
        o.status === "active" &&
        can(ctx, "business.view", { branchId: o.id }) &&
        can(ctx, "reports.view", { branchId: o.id }),
    );
    const available = reachable.map((o) => ({ branchId: o.id, name: o.name }));
    const wanted = filter.branchIds?.length ? new Set(filter.branchIds) : null;
    const picked = wanted ? reachable.filter((o) => wanted.has(o.id)) : reachable;
    // A filter that matches nothing the person can see shows everything they can see, never nothing and never more.
    const chosen = picked.length > 0 ? picked : reachable;

    const reference = chosen[0] ?? reachable[0];
    const today = reference
      ? businessDate(now, reference.timezone, reference.businessDayCutoff)
      : now.toISOString().slice(0, 10);
    const period = resolvePeriod(filter, today);
    if (chosen.length === 0) {
      return {
        period,
        available,
        outlets: [],
        totals: emptyTotals(),
        previousTotals: emptyTotals(),
        changes: {
          netSalesPaise: null,
          billsCount: null,
          aovPaise: null,
          ordersPlaced: null,
          ordersServed: null,
          ordersCancelled: null,
        },
        daily: datesInRange(period.from, period.to).map((date) => ({
          date,
          salesPaise: 0,
          bills: 0,
          orders: 0,
          byOutlet: {},
        })),
        hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 })),
        topItems: [],
        payments: [],
        live: [],
        exceptions: [],
      };
    }

    const ids = chosen.map((o) => o.id);
    const range = { from: period.from, to: period.to };
    const before = period.previous;

    // Orders: one read for both windows, then counted by each outlet's own business date and local hour.
    const windowStart = new Date(`${addDays(before.from, -1)}T00:00:00Z`);
    const windowEnd = new Date(`${addDays(period.to, 2)}T00:00:00Z`);

    // The three reads do not depend on each other, so they run together.
    const [perOutlet, { rows, live }, view] = await Promise.all([
      // Money, items and payments per outlet, from the report services.
      Promise.all(
        chosen.map(async (o) => {
          const [sales, prevSales, items, pay] = await Promise.all([
            getOverviewReport(ctx, { branchId: o.id, ...range }),
            getOverviewReport(ctx, { branchId: o.id, ...before }),
            getItemPerformanceReport(ctx, { branchId: o.id, ...range }),
            getPaymentMethodsReport(ctx, { branchId: o.id, ...range }),
          ]);
          return { outlet: o, sales, prevSales, items: items.items, methods: pay.methods };
        }),
      ),
      forTenant(ctx, async (tx) => {
        const rows = await tx
          .select({ branchId: orders.branchId, status: orders.status, placedAt: orders.placedAt })
          .from(orders)
          .where(
            and(
              inArray(orders.branchId, ids),
              excludeTestRows(orders.isTest),
              gte(orders.placedAt, windowStart),
              lt(orders.placedAt, windowEnd),
            ),
          );
        const active = await tx
          .select({
            branchId: orders.branchId,
            status: orders.status,
            n: sql<number>`count(*)::int`,
          })
          .from(orders)
          .where(
            and(
              inArray(orders.branchId, ids),
              excludeTestRows(orders.isTest),
              inArray(orders.status, [
                "pending_confirmation",
                "confirmed",
                "in_preparation",
                "ready",
              ]),
            ),
          )
          .groupBy(orders.branchId, orders.status);
        const sessions = await tx
          .select({ branchId: tableSessions.branchId, n: sql<number>`count(*)::int` })
          .from(tableSessions)
          .where(
            and(
              inArray(tableSessions.branchId, ids),
              ne(tableSessions.status, "closed"),
              sql`not ${tableSessions.solo}`,
            ),
          )
          .groupBy(tableSessions.branchId);
        return { rows, live: { active, sessions } };
      }),
      getBusinessView(ctx, now),
    ]);

    const days = new Map(
      datesInRange(period.from, period.to).map((date) => [
        date,
        { date, salesPaise: 0, bills: 0, orders: 0, byOutlet: {} } as InsightsDay,
      ]),
    );
    const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }));
    const counts = new Map(
      ids.map((id) => [id, { placed: 0, served: 0, cancelled: 0, prevPlaced: 0 }]),
    );
    const byId = new Map(chosen.map((o) => [o.id, o]));
    for (const r of rows) {
      const o = byId.get(r.branchId);
      const c = counts.get(r.branchId);
      if (!o || !c) continue;
      const date = businessDate(r.placedAt, o.timezone, o.businessDayCutoff);
      if (date >= before.from && date <= before.to) {
        c.prevPlaced += 1;
        continue;
      }
      const day = days.get(date);
      if (!day) continue;
      c.placed += 1;
      if (SERVED.has(r.status)) c.served += 1;
      if (NOT_HAPPENED.has(r.status)) c.cancelled += 1;
      day.orders += 1;
      const slot = (day.byOutlet[r.branchId] ??= { salesPaise: 0, orders: 0 });
      slot.orders += 1;
      const hour = zonedParts(r.placedAt, o.timezone).hour;
      const bucket = hourly[hour];
      if (bucket) bucket.orders += 1;
    }

    const outlets: OutletInsight[] = [];
    const totals = emptyTotals();
    const previousTotals = emptyTotals();
    let billed = 0;
    let previousBilled = 0;
    const itemMap = new Map<string, { quantity: number; netPaise: number }>();
    const payMap = new Map<string, { amountPaise: number; count: number }>();
    for (const p of perOutlet) {
      const c = counts.get(p.outlet.id) ?? { placed: 0, served: 0, cancelled: 0, prevPlaced: 0 };
      outlets.push({
        branchId: p.outlet.id,
        name: p.outlet.name,
        netSalesPaise: p.sales.netSalesPaise,
        totalBilledPaise: p.sales.totalBilledPaise,
        billsCount: p.sales.totalBillsCount,
        aovPaise: p.sales.aovPaise,
        ordersPlaced: c.placed,
        ordersServed: c.served,
        ordersCancelled: c.cancelled,
        previous: {
          netSalesPaise: p.prevSales.netSalesPaise,
          billsCount: p.prevSales.totalBillsCount,
          ordersPlaced: c.prevPlaced,
        },
      });
      totals.netSalesPaise += p.sales.netSalesPaise;
      totals.billsCount += p.sales.totalBillsCount;
      totals.ordersPlaced += c.placed;
      totals.ordersServed += c.served;
      totals.ordersCancelled += c.cancelled;
      billed += p.sales.totalBilledPaise;
      previousTotals.netSalesPaise += p.prevSales.netSalesPaise;
      previousTotals.billsCount += p.prevSales.totalBillsCount;
      previousTotals.ordersPlaced += c.prevPlaced;
      previousBilled += p.prevSales.totalBilledPaise;

      for (const d of p.sales.dailyTrend) {
        const day = days.get(d.date);
        if (!day) continue;
        day.salesPaise += d.netSalesPaise;
        day.bills += d.billsCount;
        const slot = (day.byOutlet[p.outlet.id] ??= { salesPaise: 0, orders: 0 });
        slot.salesPaise += d.netSalesPaise;
      }
      for (const i of p.items) {
        const hit = itemMap.get(i.itemName) ?? { quantity: 0, netPaise: 0 };
        hit.quantity += i.quantitySold;
        hit.netPaise += i.netPaise;
        itemMap.set(i.itemName, hit);
      }
      for (const m of p.methods) {
        const hit = payMap.get(m.method) ?? { amountPaise: 0, count: 0 };
        hit.amountPaise += m.amountPaise;
        hit.count += m.count;
        payMap.set(m.method, hit);
      }
    }
    totals.aovPaise = totals.billsCount > 0 ? Math.round(billed / totals.billsCount) : 0;
    previousTotals.aovPaise =
      previousTotals.billsCount > 0 ? Math.round(previousBilled / previousTotals.billsCount) : 0;

    const collected = [...payMap.values()].reduce((n, m) => n + m.amountPaise, 0);
    const liveRows: LiveOutlet[] = [];
    const openById = new Map(view.outlets.map((o) => [o.branchId, o.open]));
    for (const o of chosen) {
      const n = (statuses: string[]) =>
        live.active
          .filter((r) => r.branchId === o.id && statuses.includes(r.status))
          .reduce((s, r) => s + r.n, 0);
      liveRows.push({
        branchId: o.id,
        name: o.name,
        open: openById.get(o.id) ?? false,
        waiting: n(["pending_confirmation"]),
        cooking: n(["confirmed", "in_preparation"]),
        ready: n(["ready"]),
        tablesInUse: live.sessions.find((s) => s.branchId === o.id)?.n ?? 0,
      });
    }

    return {
      period,
      available,
      outlets,
      totals,
      previousTotals,
      changes: {
        netSalesPaise: percentChange(totals.netSalesPaise, previousTotals.netSalesPaise),
        billsCount: percentChange(totals.billsCount, previousTotals.billsCount),
        aovPaise: percentChange(totals.aovPaise, previousTotals.aovPaise),
        ordersPlaced: percentChange(totals.ordersPlaced, previousTotals.ordersPlaced),
        ordersServed: percentChange(totals.ordersServed, previousTotals.ordersServed),
        ordersCancelled: percentChange(totals.ordersCancelled, previousTotals.ordersCancelled),
      },
      daily: [...days.values()],
      hourly,
      topItems: [...itemMap.entries()]
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.netPaise - a.netPaise)
        .slice(0, TOP_ITEMS),
      payments: [...payMap.entries()]
        .map(([method, v]) => ({
          method,
          ...v,
          sharePercent: collected > 0 ? Math.round((v.amountPaise * 100) / collected) : 0,
        }))
        .sort((a, b) => b.amountPaise - a.amountPaise),
      live: liveRows,
      exceptions: view.exceptions.filter((e) => ids.includes(e.branchId)),
    };
  },
);
