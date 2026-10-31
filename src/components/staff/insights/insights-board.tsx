"use client";

import {
  useActionState,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  ChefHat,
  Clock,
  Minus,
  Sparkles,
  Store,
  Table2,
  Trophy,
  Utensils,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MoneyText } from "@/components/shared/money-text";
import { EmptyState } from "@/components/shared/state-panels";
import { switchOutletAction } from "@/app/(staff)/app/actions";
import { cn } from "@/lib/cn";
import { IDLE } from "@/lib/http/action";
import { formatInr } from "@/lib/money";
import type { BusinessInsights, InsightsTotals } from "@/modules/reports/client";
import { compactInr, hourLabel, longDate, methodLabel, percentLabel, shortDate } from "./format";

/**
 * The stakeholder overview (braindump A140). Everything on it is read only and comes from one server read, so the tiles, the
 * charts and the tables always agree. Colours are tokens: each outlet keeps its colour whatever the filter, and a chart can
 * always be read as a table.
 */

const SLOT_COUNT = 8;
const slotColor = (index: number) => `var(--color-chart-${Math.min(index, SLOT_COUNT - 1) + 1})`;

const AXIS_TICK = { fill: "var(--color-text-muted)", fontSize: 12 } as const;
const GRID = "var(--color-chart-grid)";

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/* ---------- Small pieces ---------- */

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex gap-0.5 rounded-(--button-radius) border border-border bg-surface-sunken p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-9 rounded-(--radius-control) px-3 text-sm font-medium transition-colors duration-(--duration-fast)",
            value === o.value
              ? "bg-surface text-primary shadow-float"
              : "text-text-muted hover:text-text",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Change against the window before. Direction is said in words and an arrow, never by colour alone. */
function Delta({ change, goodWhenUp = true }: { change: number | null; goodWhenUp?: boolean }) {
  if (change === null)
    return <span className="text-sm text-text-muted">No earlier data to compare</span>;
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  const good = change === 0 ? null : change > 0 === goodWhenUp;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-sm font-medium",
        good === null ? "text-text-muted" : good ? "text-success" : "text-danger",
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {percentLabel(change)}
      <span className="font-normal text-text-muted">&nbsp;vs before</span>
    </span>
  );
}

function ChartTooltip({
  active,
  title,
  rows,
}: {
  active?: boolean;
  title: string;
  rows: { name: string; value: string; color: string }[];
}) {
  if (!active) return null;
  return (
    <div className="min-w-40 rounded-(--card-radius) border border-border bg-surface p-3 text-sm shadow-float">
      <p className="mb-1.5 font-medium">{title}</p>
      <ul className="flex flex-col gap-1">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-2 text-text-muted">
              <span
                className="size-2.5 shrink-0 rounded-sm"
                style={{ background: r.color }}
                aria-hidden="true"
              />
              {r.name}
            </span>
            <span className="money font-mono font-medium">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A chart card whose chart can be swapped for the same numbers as a table (the accessible, inspectable view). */
function ChartCard({
  title,
  description,
  controls,
  chart,
  table,
}: {
  title: string;
  description?: string;
  controls?: ReactNode;
  chart: ReactNode;
  table: { columns: string[]; rows: (string | number)[][] };
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {controls}
          <button
            type="button"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-(--button-radius) border border-border px-3 text-sm font-medium text-text-muted hover:bg-surface-sunken hover:text-text"
          >
            {asTable ? (
              <BarChart3 className="size-4" aria-hidden="true" />
            ) : (
              <Table2 className="size-4" aria-hidden="true" />
            )}
            {asTable ? "Show chart" : "Show table"}
          </button>
        </div>
      </CardHeader>
      <CardContent>
        {asTable ? (
          <div className="max-h-80 overflow-auto rounded-(--radius-control) border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-sunken text-left">
                <tr>
                  {table.columns.map((c, i) => (
                    <th
                      key={c}
                      scope="col"
                      className={cn("px-3 py-2 font-medium", i > 0 && "text-right")}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {table.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, i) => (
                      <td
                        key={i}
                        className={cn("px-3 py-2", i > 0 && "money text-right font-mono")}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          chart
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- Tiles ---------- */

function Sparkline({ values, animate }: { values: number[]; animate: boolean }) {
  const id = useId();
  if (values.length < 2) return null;
  const data = values.map((v, i) => ({ i, v }));
  return (
    <div className="h-20 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[(min: number) => Math.floor(min * 0.8), "dataMax"]} />
          <Area
            type="monotone"
            dataKey="v"
            stroke="var(--color-chart-1)"
            strokeWidth={2}
            fill={`url(#${id})`}
            dot={false}
            isAnimationActive={animate}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Kpis({ data, animate }: { data: BusinessInsights; animate: boolean }) {
  const t = data.totals;
  const c = data.changes;
  const tiles: {
    key: keyof InsightsTotals;
    label: string;
    value: ReactNode;
    goodWhenUp?: boolean;
    hint?: string;
  }[] = [
    { key: "ordersPlaced", label: "Orders placed", value: t.ordersPlaced },
    {
      key: "ordersServed",
      label: "Orders served",
      value: t.ordersServed,
      hint: t.ordersPlaced
        ? `${Math.round((t.ordersServed * 100) / t.ordersPlaced)}% of placed`
        : undefined,
    },
    {
      key: "aovPaise",
      label: "Average bill",
      value: <MoneyText paise={t.aovPaise} trimZeroDecimals />,
    },
    {
      key: "ordersCancelled",
      label: "Cancelled or declined",
      value: t.ordersCancelled,
      goodWhenUp: false,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card className="col-span-2 flex flex-col justify-between overflow-hidden bg-linear-to-br from-primary-soft to-surface lg:row-span-2">
        <CardHeader className="pb-1">
          <CardDescription className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            Sales
          </CardDescription>
          <CardTitle className="text-4xl font-semibold tracking-tight">
            <MoneyText paise={t.netSalesPaise} trimZeroDecimals className="font-display" />
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col justify-end gap-1 pt-1">
          <Delta change={c.netSalesPaise} />
          <p className="text-sm text-text-muted">
            {t.billsCount} {t.billsCount === 1 ? "bill" : "bills"} over {data.period.days}{" "}
            {data.period.days === 1 ? "day" : "days"}
          </p>
          <Sparkline values={data.daily.map((d) => d.salesPaise)} animate={animate} />
        </CardContent>
      </Card>
      {tiles.map((tile) => (
        <Card key={tile.key}>
          <CardHeader className="pb-1">
            <CardDescription>{tile.label}</CardDescription>
            <CardTitle className="text-3xl font-semibold tracking-tight">{tile.value}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5 pt-1">
            <Delta change={c[tile.key]} goodWhenUp={tile.goodWhenUp} />
            {tile.hint ? <p className="text-sm text-text-muted">{tile.hint}</p> : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/* ---------- Right now ---------- */

function OpenOutlet({ branchId }: { branchId: string }) {
  const [, action, pending] = useActionState(switchOutletAction, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="branchId" value={branchId} />
      <input type="hidden" name="open" value="1" />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        Open outlet
        <ArrowRight aria-hidden="true" />
      </Button>
    </form>
  );
}

export function LiveStrip({ data, openable }: { data: BusinessInsights; openable: string[] }) {
  const slot = new Map(data.available.map((o, i) => [o.branchId, i]));
  return (
    <section aria-labelledby="live-heading" className="flex flex-col gap-3">
      <h2 id="live-heading" className="flex items-center gap-2 text-lg font-semibold">
        <span className="relative flex size-2.5" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-success" />
        </span>
        Right now
      </h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.live.map((o) => (
          <Card key={o.branchId} className="overflow-hidden">
            <div
              className="h-1"
              style={{ background: slotColor(slot.get(o.branchId) ?? 0) }}
              aria-hidden="true"
            />
            <CardContent className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate text-base font-semibold">{o.name}</p>
                <Badge tone={o.open ? "success" : "neutral"}>{o.open ? "Open" : "Closed"}</Badge>
              </div>
              <dl className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: "Waiting", value: o.waiting, icon: Clock },
                  { label: "Cooking", value: o.cooking, icon: ChefHat },
                  { label: "Ready", value: o.ready, icon: Utensils },
                  { label: "Tables", value: o.tablesInUse, icon: Table2 },
                ].map(({ label, value, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex flex-col items-center gap-0.5 rounded-(--radius-control) bg-surface-sunken px-1 py-2"
                  >
                    <Icon className="size-4 text-text-muted" aria-hidden="true" />
                    <dd className="text-xl font-semibold tabular-nums">{value}</dd>
                    <dt className="text-xs text-text-muted">{label}</dt>
                  </div>
                ))}
              </dl>
              {openable.includes(o.branchId) ? <OpenOutlet branchId={o.branchId} /> : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}

/* ---------- Highlights ---------- */

export function Highlights({ data }: { data: BusinessInsights }) {
  const items: { label: string; value: string; note?: string }[] = [];
  const bestDay = [...data.daily].sort((a, b) => b.salesPaise - a.salesPaise)[0];
  if (bestDay && bestDay.salesPaise > 0 && data.daily.length > 1) {
    items.push({
      label: "Best day",
      value: longDate(bestDay.date),
      note: formatInr(bestDay.salesPaise, { trimZeroDecimals: true }),
    });
  }
  const peak = [...data.hourly].sort((a, b) => b.orders - a.orders)[0];
  if (peak && peak.orders > 0)
    items.push({
      label: "Busiest hour",
      value: hourLabel(peak.hour),
      note: `${peak.orders} orders placed`,
    });
  const lead = [...data.outlets].sort((a, b) => b.netSalesPaise - a.netSalesPaise)[0];
  if (lead && lead.netSalesPaise > 0 && data.outlets.length > 1 && data.totals.netSalesPaise > 0) {
    items.push({
      label: "Leading outlet",
      value: lead.name,
      note: `${Math.round((lead.netSalesPaise * 100) / data.totals.netSalesPaise)}% of sales`,
    });
  }
  const top = data.topItems[0];
  if (top) items.push({ label: "Best seller", value: top.name, note: `${top.quantity} sold` });
  if (items.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Highlights">
      {items.map((i) => (
        <li
          key={i.label}
          className="flex items-start gap-3 rounded-(--card-radius) border border-border bg-surface p-3"
        >
          <Trophy className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm text-text-muted">{i.label}</p>
            <p className="truncate font-semibold">{i.value}</p>
            {i.note ? <p className="text-sm text-text-muted">{i.note}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------- Performance tab ---------- */

type Metric = "sales" | "orders";
type Shape = "area" | "bars" | "line";
type Split = "all" | "outlet";

export function TrendChart({
  data,
  animate,
  fixed,
}: {
  data: BusinessInsights;
  animate: boolean;
  /** A dashboard widget fixes its own metric, style and grouping, so the controls are left out. */
  fixed?: { metric: Metric; shape: Shape; split: Split };
}) {
  const [metric, setMetric] = useState<Metric>(fixed?.metric ?? "sales");
  const [shape, setShape] = useState<Shape>(fixed?.shape ?? "area");
  const [split, setSplit] = useState<Split>(fixed?.split ?? "all");
  const gradient = useId();
  const slot = useMemo(
    () => new Map(data.available.map((o, i) => [o.branchId, i])),
    [data.available],
  );
  const outletsSplit = split === "outlet" && data.outlets.length > 1;

  const series = outletsSplit
    ? data.outlets.map((o) => ({
        key: o.branchId,
        name: o.name,
        color: slotColor(slot.get(o.branchId) ?? 0),
      }))
    : [
        {
          key: "total",
          name: metric === "sales" ? "Sales" : "Orders",
          color: "var(--color-chart-1)",
        },
      ];
  const value = (d: BusinessInsights["daily"][number], key: string) => {
    if (key === "total") return metric === "sales" ? d.salesPaise : d.orders;
    const o = d.byOutlet[key];
    return o ? (metric === "sales" ? o.salesPaise : o.orders) : 0;
  };
  const rows = data.daily.map((d) => ({
    date: d.date,
    label: shortDate(d.date),
    ...Object.fromEntries(series.map((s) => [s.key, value(d, s.key)])),
  }));
  const fmt = (n: number) =>
    metric === "sales" ? formatInr(n, { trimZeroDecimals: true }) : String(n);
  const axisFmt = (n: number) => (metric === "sales" ? compactInr(n) : String(n));
  const empty = rows.every((r) =>
    series.every((s) => (r as Record<string, number | string>)[s.key] === 0),
  );

  const tooltip = (props: {
    active?: boolean;
    label?: string | number;
    payload?: ReadonlyArray<{ dataKey?: unknown; payload?: { date?: string } }>;
  }) => {
    const date = props.payload?.[0]?.payload?.date;
    if (!props.active || !date) return null;
    const day = data.daily.find((d) => d.date === date);
    if (!day) return null;
    const list = series.map((s) => ({
      name: s.name,
      value: fmt(value(day, s.key)),
      color: s.color,
    }));
    if (outletsSplit)
      list.push({
        name: "Together",
        value: fmt(metric === "sales" ? day.salesPaise : day.orders),
        color: "var(--color-border-strong)",
      });
    return <ChartTooltip active title={longDate(date)} rows={list} />;
  };

  const common = { data: rows, margin: { top: 8, right: 8, bottom: 0, left: 0 } };
  const axes = [
    <CartesianGrid key="g" vertical={false} stroke={GRID} />,
    <XAxis
      key="x"
      dataKey="label"
      tickLine={false}
      axisLine={false}
      tick={AXIS_TICK}
      minTickGap={24}
    />,
    <YAxis
      key="y"
      tickLine={false}
      axisLine={false}
      tick={AXIS_TICK}
      width={52}
      tickFormatter={axisFmt}
      allowDecimals={false}
    />,
  ];

  let chart: ReactNode;
  if (shape === "bars") {
    chart = (
      <BarChart {...common}>
        {axes}
        <Tooltip content={tooltip} cursor={{ fill: "var(--color-surface-sunken)", opacity: 0.7 }} />
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.name}
            fill={s.color}
            stackId={outletsSplit ? "stack" : undefined}
            stroke="var(--color-surface)"
            strokeWidth={outletsSplit ? 2 : 0}
            radius={!outletsSplit || i === series.length - 1 ? [4, 4, 0, 0] : 0}
            maxBarSize={36}
            isAnimationActive={animate}
          />
        ))}
      </BarChart>
    );
  } else if (shape === "line") {
    chart = (
      <LineChart {...common}>
        {axes}
        <Tooltip content={tooltip} cursor={{ stroke: "var(--color-border-strong)" }} />
        {series.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={s.color}
            strokeWidth={2}
            dot={
              rows.length <= 14
                ? { r: 3, fill: s.color, stroke: "var(--color-surface)", strokeWidth: 2 }
                : false
            }
            activeDot={{ r: 5, fill: s.color, stroke: "var(--color-surface)", strokeWidth: 2 }}
            isAnimationActive={animate}
          />
        ))}
      </LineChart>
    );
  } else {
    chart = (
      <AreaChart {...common}>
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.key} id={`${gradient}-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={outletsSplit ? 0.55 : 0.4} />
              <stop offset="100%" stopColor={s.color} stopOpacity={outletsSplit ? 0.15 : 0.02} />
            </linearGradient>
          ))}
        </defs>
        {axes}
        <Tooltip content={tooltip} cursor={{ stroke: "var(--color-border-strong)" }} />
        {series.map((s, i) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stackId={outletsSplit ? "stack" : undefined}
            stroke={s.color}
            strokeWidth={2}
            fill={`url(#${gradient}-${i})`}
            isAnimationActive={animate}
          />
        ))}
      </AreaChart>
    );
  }

  return (
    <ChartCard
      title={metric === "sales" ? "Sales over time" : "Orders over time"}
      description={`${shortDate(data.period.from)} to ${shortDate(data.period.to)}, by business day.`}
      controls={
        fixed ? undefined : (
          <>
            <Segmented<Metric>
              label="What to show"
              value={metric}
              onChange={setMetric}
              options={[
                { value: "sales", label: "Sales" },
                { value: "orders", label: "Orders" },
              ]}
            />
            <Segmented<Shape>
              label="Chart style"
              value={shape}
              onChange={setShape}
              options={[
                { value: "area", label: "Area" },
                { value: "bars", label: "Bars" },
                { value: "line", label: "Line" },
              ]}
            />
            {data.outlets.length > 1 ? (
              <Segmented<Split>
                label="Grouping"
                value={split}
                onChange={setSplit}
                options={[
                  { value: "all", label: "Together" },
                  { value: "outlet", label: "By outlet" },
                ]}
              />
            ) : null}
          </>
        )
      }
      chart={
        empty ? (
          <EmptyState
            title="Nothing in this period yet"
            body="Sales and orders appear here as soon as the first bill is paid."
            icon={BarChart3}
            className="py-16"
          />
        ) : (
          <div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chart as React.ReactElement}
              </ResponsiveContainer>
            </div>
            {outletsSplit ? (
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Outlets">
                {series.map((s) => (
                  <li key={s.key} className="inline-flex items-center gap-2 text-text-muted">
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ background: s.color }}
                      aria-hidden="true"
                    />
                    {s.name}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )
      }
      table={{
        columns: ["Day", ...series.map((s) => s.name), ...(outletsSplit ? ["Together"] : [])],
        rows: data.daily.map((d) => [
          longDate(d.date),
          ...series.map((s) => fmt(value(d, s.key))),
          ...(outletsSplit ? [fmt(metric === "sales" ? d.salesPaise : d.orders)] : []),
        ]),
      }}
    />
  );
}

/* ---------- Outlets tab ---------- */

export function OutletsTab({
  data,
  animate,
  parts,
}: {
  data: BusinessInsights;
  animate: boolean;
  /** A dashboard widget shows one part; the overview shows all three. */
  parts?: ("ranking" | "orders" | "table")[];
}) {
  const show = (p: "ranking" | "orders" | "table") => !parts || parts.includes(p);
  const slot = new Map(data.available.map((o, i) => [o.branchId, i]));
  const ranked = [...data.outlets].sort((a, b) => b.netSalesPaise - a.netSalesPaise);
  const top = ranked[0]?.netSalesPaise ?? 0;
  const change = (now: number, before: number) =>
    before > 0 ? Math.round(((now - before) * 100) / before) : null;
  const funnel = data.outlets.map((o) => ({
    name: o.name,
    Placed: o.ordersPlaced,
    Served: o.ordersServed,
    Cancelled: o.ordersCancelled,
  }));
  const funnelSeries = [
    { key: "Placed", color: "var(--color-chart-1)" },
    { key: "Served", color: "var(--color-chart-3)" },
    { key: "Cancelled", color: "var(--color-chart-8)" },
  ];

  return (
    <div className={cn("grid gap-4", !parts && "lg:grid-cols-2")}>
      {show("ranking") ? (
        <Card>
          <CardHeader>
            <CardTitle>Sales by outlet</CardTitle>
            <CardDescription>Ranked, with the change against the period before.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {ranked.map((o) => (
              <div key={o.branchId} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="inline-flex min-w-0 items-center gap-2 font-medium">
                    <Store className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
                    <span className="truncate">{o.name}</span>
                  </span>
                  <MoneyText paise={o.netSalesPaise} trimZeroDecimals className="font-semibold" />
                </div>
                <div
                  className="h-2.5 overflow-hidden rounded-full bg-surface-sunken"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-(--duration-sheet) ease-(--ease-out-soft)"
                    style={{
                      width: `${top > 0 ? Math.max(2, Math.round((o.netSalesPaise * 100) / top)) : 0}%`,
                      background: slotColor(slot.get(o.branchId) ?? 0),
                    }}
                  />
                </div>
                <Delta change={change(o.netSalesPaise, o.previous.netSalesPaise)} />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {show("orders") ? (
        <ChartCard
          title="Orders by outlet"
          description="Placed, served, and cancelled or declined."
          chart={
            <div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={funnel} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke={GRID} />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} tick={AXIS_TICK} />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tick={AXIS_TICK}
                      width={36}
                      allowDecimals={false}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--color-surface-sunken)", opacity: 0.7 }}
                      content={(p) => (
                        <ChartTooltip
                          active={p.active}
                          title={String(p.label ?? "")}
                          rows={funnelSeries.map((s) => ({
                            name: s.key,
                            value: String(
                              (p.payload?.[0]?.payload as Record<string, number> | undefined)?.[
                                s.key
                              ] ?? 0,
                            ),
                            color: s.color,
                          }))}
                        />
                      )}
                    />
                    {funnelSeries.map((s) => (
                      <Bar
                        key={s.key}
                        dataKey={s.key}
                        fill={s.color}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                        isAnimationActive={animate}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Legend">
                {funnelSeries.map((s) => (
                  <li key={s.key} className="inline-flex items-center gap-2 text-text-muted">
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ background: s.color }}
                      aria-hidden="true"
                    />
                    {s.key}
                  </li>
                ))}
              </ul>
            </div>
          }
          table={{
            columns: ["Outlet", "Placed", "Served", "Cancelled"],
            rows: data.outlets.map((o) => [
              o.name,
              o.ordersPlaced,
              o.ordersServed,
              o.ordersCancelled,
            ]),
          }}
        />
      ) : null}

      {show("table") ? (
        <Card className={parts ? undefined : "lg:col-span-2"}>
          <CardHeader>
            <CardTitle>Side by side</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-xl text-sm">
              <thead className="text-left text-text-muted">
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Outlet
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Sales
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Change
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Bills
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Average bill
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Orders
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">
                    Served
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ranked.map((o) => {
                  const c = change(o.netSalesPaise, o.previous.netSalesPaise);
                  return (
                    <tr key={o.branchId}>
                      <th scope="row" className="py-2.5 pr-3 text-left font-medium">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-sm"
                            style={{ background: slotColor(slot.get(o.branchId) ?? 0) }}
                            aria-hidden="true"
                          />
                          {o.name}
                        </span>
                      </th>
                      <td className="px-3 py-2.5 text-right">
                        <MoneyText paise={o.netSalesPaise} trimZeroDecimals />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {c === null ? "None before" : percentLabel(c)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{o.billsCount}</td>
                      <td className="px-3 py-2.5 text-right">
                        <MoneyText paise={o.aovPaise} trimZeroDecimals />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{o.ordersPlaced}</td>
                      <td className="py-2.5 pl-3 text-right tabular-nums">
                        {o.ordersPlaced > 0
                          ? `${Math.round((o.ordersServed * 100) / o.ordersPlaced)}%`
                          : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

/* ---------- Menu and timing tab ---------- */

export function MenuTimingTab({
  data,
  animate,
  parts,
}: {
  data: BusinessInsights;
  animate: boolean;
  /** A dashboard widget shows one part; the overview shows all three. */
  parts?: ("sellers" | "payments" | "hours")[];
}) {
  const show = (p: "sellers" | "payments" | "hours") => !parts || parts.includes(p);
  const topQty = Math.max(1, ...data.topItems.map((i) => i.netPaise));
  const peak = Math.max(0, ...data.hourly.map((h) => h.orders));
  const payTotal = data.payments.reduce((n, p) => n + p.amountPaise, 0);
  const hours = data.hourly.filter((h) => h.orders > 0);
  const shown =
    hours.length > 0
      ? data.hourly.slice(
          Math.max(0, hours[0]!.hour - 1),
          Math.min(24, hours[hours.length - 1]!.hour + 2),
        )
      : data.hourly.slice(8, 24);

  return (
    <div className={cn("grid gap-4", !parts && "lg:grid-cols-2")}>
      {show("sellers") ? (
        <Card>
          <CardHeader>
            <CardTitle>Best sellers</CardTitle>
            <CardDescription>By sales, across the outlets in view.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.topItems.length === 0 ? (
              <EmptyState
                title="No items sold yet"
                body="Dishes appear here once bills are paid."
                icon={Utensils}
                className="py-10"
              />
            ) : (
              <ol className="flex flex-col gap-3">
                {data.topItems.map((item, i) => (
                  <li key={item.name} className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate">
                        <span className="mr-2 text-text-muted tabular-nums">{i + 1}</span>
                        <span className="font-medium">{item.name}</span>
                      </span>
                      <span className="shrink-0 text-sm text-text-muted">
                        {item.quantity} sold &middot;{" "}
                        <MoneyText paise={item.netPaise} trimZeroDecimals className="text-text" />
                      </span>
                    </div>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-surface-sunken"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full rounded-full bg-(--color-chart-1)"
                        style={{
                          width: `${Math.max(3, Math.round((item.netPaise * 100) / topQty))}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      ) : null}

      {show("payments") ? (
        <ChartCard
          title="How guests pay"
          description="Money collected, by payment method."
          chart={
            data.payments.length === 0 ? (
              <EmptyState
                title="No payments yet"
                body="Payment methods appear here once guests pay."
                icon={BarChart3}
                className="py-10"
              />
            ) : (
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                <div className="relative size-48 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.payments}
                        dataKey="amountPaise"
                        nameKey="method"
                        innerRadius={58}
                        outerRadius={88}
                        paddingAngle={2}
                        stroke="var(--color-surface)"
                        strokeWidth={2}
                        isAnimationActive={animate}
                      >
                        {data.payments.map((p, i) => (
                          <Cell key={p.method} fill={slotColor(i)} />
                        ))}
                      </Pie>
                      <Tooltip
                        content={(p) => {
                          const row = p.payload?.[0]?.payload as
                            (typeof data.payments)[number] | undefined;
                          if (!row) return null;
                          const idx = data.payments.findIndex((x) => x.method === row.method);
                          return (
                            <ChartTooltip
                              active={p.active}
                              title={methodLabel(row.method)}
                              rows={[
                                {
                                  name: `${row.sharePercent}% of money`,
                                  value: formatInr(row.amountPaise, { trimZeroDecimals: true }),
                                  color: slotColor(idx),
                                },
                              ]}
                            />
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xs text-text-muted">Collected</span>
                    <span className="money font-mono text-lg font-semibold">
                      {compactInr(payTotal)}
                    </span>
                  </div>
                </div>
                <ul className="flex w-full flex-col gap-2" aria-label="Payment methods">
                  {data.payments.map((p, i) => (
                    <li key={p.method} className="flex items-center justify-between gap-3 text-sm">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="size-2.5 rounded-sm"
                          style={{ background: slotColor(i) }}
                          aria-hidden="true"
                        />
                        {methodLabel(p.method)}
                      </span>
                      <span className="text-text-muted">
                        {p.sharePercent}% &middot;{" "}
                        <MoneyText paise={p.amountPaise} trimZeroDecimals className="text-text" />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          }
          table={{
            columns: ["Method", "Share", "Amount"],
            rows: data.payments.map((p) => [
              methodLabel(p.method),
              `${p.sharePercent}%`,
              formatInr(p.amountPaise, { trimZeroDecimals: true }),
            ]),
          }}
        />
      ) : null}

      {show("hours") ? (
        <div className={parts ? undefined : "lg:col-span-2"}>
          <ChartCard
            title="Busiest hours"
            description="Orders placed through the day, added up over the period."
            chart={
              peak === 0 ? (
                <EmptyState
                  title="No orders yet"
                  body="The busy hours show up once orders come in."
                  icon={Clock}
                  className="py-10"
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={shown} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke={GRID} />
                      <XAxis
                        dataKey="hour"
                        tickLine={false}
                        axisLine={false}
                        tick={AXIS_TICK}
                        tickFormatter={hourLabel}
                        interval="preserveStartEnd"
                        minTickGap={16}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tick={AXIS_TICK}
                        width={32}
                        allowDecimals={false}
                      />
                      <Tooltip
                        cursor={{ fill: "var(--color-surface-sunken)", opacity: 0.7 }}
                        content={(p) => {
                          const row = p.payload?.[0]?.payload as
                            { hour: number; orders: number } | undefined;
                          if (!row) return null;
                          return (
                            <ChartTooltip
                              active={p.active}
                              title={hourLabel(row.hour)}
                              rows={[
                                {
                                  name: "Orders",
                                  value: String(row.orders),
                                  color: "var(--color-chart-1)",
                                },
                              ]}
                            />
                          );
                        }}
                      />
                      <Bar
                        dataKey="orders"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                        isAnimationActive={animate}
                      >
                        {shown.map((h) => (
                          <Cell
                            key={h.hour}
                            fill="var(--color-chart-1)"
                            fillOpacity={h.orders === peak ? 1 : 0.5}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )
            }
            table={{
              columns: ["Hour", "Orders"],
              rows: data.hourly
                .filter((h) => h.orders > 0)
                .map((h) => [hourLabel(h.hour), h.orders]),
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

/* ---------- Needs a look, and a single number tile ---------- */

export function NeedsLook({
  data,
  showWhenEmpty = false,
}: {
  data: BusinessInsights;
  showWhenEmpty?: boolean;
}) {
  if (data.exceptions.length === 0 && !showWhenEmpty) return null;
  return (
    <Card className={cn(data.exceptions.length > 0 && "border-warning/50")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="size-5 text-warning" aria-hidden="true" />
          Needs a look
        </CardTitle>
        <CardDescription>What stands out at your outlets today.</CardDescription>
      </CardHeader>
      <CardContent>
        {data.exceptions.length === 0 ? (
          <p className="text-text-muted">All clear. Nothing stands out right now.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {data.exceptions.map((e) => (
              <li
                key={`${e.branchId}-${e.kind}`}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2"
              >
                <span className="font-medium">{e.outletName}</span>
                <span className="text-text-muted">{e.message}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** One headline number for a dashboard: the value, the change against the period before, and a small trend for sales. */
export function KpiWidget({
  data,
  metric,
  animate,
}: {
  data: BusinessInsights;
  metric: "sales" | "orders" | "served" | "aov" | "cancelled";
  animate: boolean;
}) {
  const t = data.totals;
  const c = data.changes;
  const tile = {
    sales: {
      label: "Sales",
      value: <MoneyText paise={t.netSalesPaise} trimZeroDecimals />,
      change: c.netSalesPaise,
      goodWhenUp: true,
    },
    orders: {
      label: "Orders placed",
      value: t.ordersPlaced,
      change: c.ordersPlaced,
      goodWhenUp: true,
    },
    served: {
      label: "Orders served",
      value: t.ordersServed,
      change: c.ordersServed,
      goodWhenUp: true,
    },
    aov: {
      label: "Average bill",
      value: <MoneyText paise={t.aovPaise} trimZeroDecimals />,
      change: c.aovPaise,
      goodWhenUp: true,
    },
    cancelled: {
      label: "Cancelled or declined",
      value: t.ordersCancelled,
      change: c.ordersCancelled,
      goodWhenUp: false,
    },
  }[metric];
  return (
    <Card className="h-full">
      <CardHeader className="pb-1">
        <CardDescription>{tile.label}</CardDescription>
        <CardTitle className="text-3xl font-semibold tracking-tight">{tile.value}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1 pt-1">
        <Delta change={tile.change} goodWhenUp={tile.goodWhenUp} />
        {metric === "sales" ? (
          <Sparkline values={data.daily.map((d) => d.salesPaise)} animate={animate} />
        ) : null}
      </CardContent>
    </Card>
  );
}

/* ---------- The board ---------- */

export function InsightsBoard({ data, openable }: { data: BusinessInsights; openable: string[] }) {
  const animate = !useReducedMotion();
  return (
    <div className="flex flex-col gap-6">
      <LiveStrip data={data} openable={openable} />

      <NeedsLook data={data} />

      <Kpis data={data} animate={animate} />
      <Highlights data={data} />

      <Tabs defaultValue="performance">
        <TabsList aria-label="Views">
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="outlets">Outlets</TabsTrigger>
          <TabsTrigger value="menu">Menu and timing</TabsTrigger>
        </TabsList>
        <TabsContent value="performance">
          <TrendChart data={data} animate={animate} />
        </TabsContent>
        <TabsContent value="outlets">
          <OutletsTab data={data} animate={animate} />
        </TabsContent>
        <TabsContent value="menu">
          <MenuTimingTab data={data} animate={animate} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
