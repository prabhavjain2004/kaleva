"use client";

import {
  Highlights,
  KpiWidget,
  LiveStrip,
  MenuTimingTab,
  NeedsLook,
  OutletsTab,
  TrendChart,
  useReducedMotion,
} from "./insights-board";
import { cn } from "@/lib/cn";
import type { BusinessInsights } from "@/modules/reports/client";
import { WIDGET_CATALOG, type WidgetConfig, type WidgetSize } from "@/modules/dashboards/client";

/** Columns each size takes on the six-column dashboard grid. A phone always shows one column. */
export const SIZE_CLASS: Record<WidgetSize, string> = {
  small: "md:col-span-2",
  medium: "md:col-span-3",
  large: "md:col-span-6",
};

/**
 * Draws one widget from the insights the server already read. A widget only chooses how to look at that data; it can never
 * ask for more of it, so a dashboard shows exactly what the person may see and nothing else.
 */
export function WidgetView({
  widget,
  data,
  openable,
  animate,
}: {
  widget: WidgetConfig;
  data: BusinessInsights;
  openable: string[];
  animate: boolean;
}) {
  switch (widget.type) {
    case "kpi": {
      const metric = (["sales", "orders", "served", "aov", "cancelled"] as const).find((m) => m === widget.metric) ?? "sales";
      return <KpiWidget data={data} metric={metric} animate={animate} />;
    }
    case "trend":
      return (
        <TrendChart
          data={data}
          animate={animate}
          fixed={{
            metric: widget.metric === "orders" ? "orders" : "sales",
            shape: widget.shape ?? "area",
            split: widget.split ?? "all",
          }}
        />
      );
    case "outlet_ranking":
      return <OutletsTab data={data} animate={animate} parts={["ranking"]} />;
    case "orders_by_outlet":
      return <OutletsTab data={data} animate={animate} parts={["orders"]} />;
    case "outlet_table":
      return <OutletsTab data={data} animate={animate} parts={["table"]} />;
    case "best_sellers":
      return <MenuTimingTab data={data} animate={animate} parts={["sellers"]} />;
    case "payments":
      return <MenuTimingTab data={data} animate={animate} parts={["payments"]} />;
    case "busy_hours":
      return <MenuTimingTab data={data} animate={animate} parts={["hours"]} />;
    case "live":
      return <LiveStrip data={data} openable={openable} />;
    case "needs_look":
      return <NeedsLook data={data} showWhenEmpty />;
    case "highlights":
      return <Highlights data={data} />;
    default:
      return null;
  }
}

/** A saved dashboard as the person sees it: widgets in order on the grid. */
export function DashboardCanvas({
  widgets,
  data,
  openable,
}: {
  widgets: WidgetConfig[];
  data: BusinessInsights;
  openable: string[];
}) {
  const animate = !useReducedMotion();
  if (widgets.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
      {widgets.map((w) => (
        <section key={w.id} aria-label={WIDGET_CATALOG[w.type].label} className={cn("min-w-0", SIZE_CLASS[w.size])}>
          <WidgetView widget={w} data={data} openable={openable} animate={animate} />
        </section>
      ))}
    </div>
  );
}
