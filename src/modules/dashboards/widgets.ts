import { z } from "zod";

/**
 * The widget catalogue of custom dashboards (braindump A141). A dashboard stores only a list of widget choices, never a
 * query: every widget is one of the fixed types below and the server draws it from the same insights read as the
 * stakeholder overview. Pure data and functions, so it is safe to import anywhere, including client components.
 */

export const WIDGET_TYPES = [
  "kpi",
  "trend",
  "outlet_ranking",
  "orders_by_outlet",
  "outlet_table",
  "best_sellers",
  "payments",
  "busy_hours",
  "live",
  "needs_look",
  "highlights",
] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

export const KPI_METRICS = ["sales", "orders", "served", "aov", "cancelled"] as const;
export type KpiMetric = (typeof KPI_METRICS)[number];
export const KPI_LABELS: Record<KpiMetric, string> = {
  sales: "Sales",
  orders: "Orders placed",
  served: "Orders served",
  aov: "Average bill",
  cancelled: "Cancelled or declined",
};

export const TREND_METRICS = ["sales", "orders"] as const;
export const TREND_SHAPES = ["area", "bars", "line"] as const;
export const TREND_SPLITS = ["all", "outlet"] as const;

/** How wide a widget is on the grid: a third, a half or the full row. */
export const WIDGET_SIZES = ["small", "medium", "large"] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
export const SIZE_LABELS: Record<WidgetSize, string> = { small: "Small", medium: "Medium", large: "Full width" };

export const MAX_WIDGETS = 24;
export const MAX_NAME = 60;

export const widgetSchema = z.object({
  /** Stable within a dashboard, so reordering never repaints or resets a widget. */
  id: z.string().min(1).max(40),
  type: z.enum(WIDGET_TYPES),
  size: z.enum(WIDGET_SIZES),
  metric: z.string().max(20).optional(),
  shape: z.enum(TREND_SHAPES).optional(),
  split: z.enum(TREND_SPLITS).optional(),
});
export type WidgetConfig = z.infer<typeof widgetSchema>;

export const widgetsSchema = z.array(widgetSchema).max(MAX_WIDGETS);

type CatalogEntry = {
  label: string;
  description: string;
  defaultSize: WidgetSize;
  /** Sizes that read well for this widget. */
  sizes: readonly WidgetSize[];
};

export const WIDGET_CATALOG: Record<WidgetType, CatalogEntry> = {
  kpi: {
    label: "Number tile",
    description: "One headline number with its change against the period before.",
    defaultSize: "small",
    sizes: ["small", "medium"],
  },
  trend: {
    label: "Sales or orders over time",
    description: "A chart across the days, as area, bars or lines, together or split by outlet.",
    defaultSize: "large",
    sizes: ["medium", "large"],
  },
  outlet_ranking: {
    label: "Sales by outlet",
    description: "Outlets ranked by sales, with the change against the period before.",
    defaultSize: "medium",
    sizes: ["medium", "large"],
  },
  orders_by_outlet: {
    label: "Orders by outlet",
    description: "Orders placed, served, and cancelled or declined, outlet by outlet.",
    defaultSize: "medium",
    sizes: ["medium", "large"],
  },
  outlet_table: {
    label: "Outlets side by side",
    description: "Sales, change, bills, average bill, orders and served for every outlet in a table.",
    defaultSize: "large",
    sizes: ["large"],
  },
  best_sellers: {
    label: "Best sellers",
    description: "The dishes that sell the most across the outlets in view.",
    defaultSize: "medium",
    sizes: ["medium", "large"],
  },
  payments: {
    label: "How guests pay",
    description: "Money collected by payment method.",
    defaultSize: "medium",
    sizes: ["medium", "large"],
  },
  busy_hours: {
    label: "Busiest hours",
    description: "Orders placed through the day.",
    defaultSize: "large",
    sizes: ["medium", "large"],
  },
  live: {
    label: "Right now",
    description: "What is waiting, cooking and ready at each outlet this minute.",
    defaultSize: "large",
    sizes: ["medium", "large"],
  },
  needs_look: {
    label: "Needs a look",
    description: "What stands out at your outlets today.",
    defaultSize: "large",
    sizes: ["medium", "large"],
  },
  highlights: {
    label: "Highlights",
    description: "Best day, busiest hour, leading outlet and best seller in one row.",
    defaultSize: "large",
    sizes: ["large"],
  },
};

export function newWidget(type: WidgetType, taken: readonly string[] = []): WidgetConfig {
  let n = taken.length + 1;
  let id = `w${n}`;
  while (taken.includes(id)) id = `w${++n}`;
  const base: WidgetConfig = { id, type, size: WIDGET_CATALOG[type].defaultSize };
  if (type === "kpi") return { ...base, metric: "sales" };
  if (type === "trend") return { ...base, metric: "sales", shape: "area", split: "all" };
  return base;
}

/**
 * Makes a stored or submitted widget safe to draw: unknown options fall back to the defaults and a size the widget does not
 * allow becomes its default size. The catalogue, not the stored value, decides what a widget may look like.
 */
export function normalizeWidget(widget: WidgetConfig): WidgetConfig {
  const entry = WIDGET_CATALOG[widget.type];
  const size = entry.sizes.includes(widget.size) ? widget.size : entry.defaultSize;
  if (widget.type === "kpi") {
    const metric = (KPI_METRICS as readonly string[]).includes(widget.metric ?? "") ? widget.metric : "sales";
    return { id: widget.id, type: "kpi", size, metric };
  }
  if (widget.type === "trend") {
    const metric = (TREND_METRICS as readonly string[]).includes(widget.metric ?? "") ? widget.metric : "sales";
    return { id: widget.id, type: "trend", size, metric, shape: widget.shape ?? "area", split: widget.split ?? "all" };
  }
  return { id: widget.id, type: widget.type, size };
}

/** What a new dashboard starts with: the things most owners look at first. */
export function starterWidgets(): WidgetConfig[] {
  const sales = newWidget("kpi");
  const orders = { ...newWidget("kpi", [sales.id]), metric: "orders" };
  const aov = { ...newWidget("kpi", [sales.id, orders.id]), metric: "aov" };
  const taken = [sales.id, orders.id, aov.id];
  const trend = newWidget("trend", taken);
  const live = newWidget("live", [...taken, trend.id]);
  return [sales, orders, aov, trend, live];
}

/** True when the same widget id appears twice, which would make two widgets share one React key. */
export function hasDuplicateIds(widgets: readonly WidgetConfig[]): boolean {
  return new Set(widgets.map((w) => w.id)).size !== widgets.length;
}
