"use client";

import { useActionState, useId, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Clock,
  Hash,
  LayoutDashboard,
  Plus,
  Sparkles,
  Store,
  Table2,
  Trash2,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { IDLE, type ActionState } from "@/lib/http/action";
import type { BusinessInsights } from "@/modules/reports/client";
import {
  KPI_LABELS,
  KPI_METRICS,
  MAX_NAME,
  MAX_WIDGETS,
  SIZE_LABELS,
  TREND_SHAPES,
  WIDGET_CATALOG,
  WIDGET_TYPES,
  newWidget,
  normalizeWidget,
  type DashboardVisibility,
  type WidgetConfig,
  type WidgetSize,
  type WidgetType,
} from "@/modules/dashboards/client";
import { SIZE_CLASS, WidgetView } from "./widget-view";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const ICONS: Record<WidgetType, LucideIcon> = {
  kpi: Hash,
  trend: TrendingUp,
  outlet_ranking: Store,
  orders_by_outlet: BarChart3,
  outlet_table: Table2,
  best_sellers: Utensils,
  payments: Wallet,
  busy_hours: Clock,
  live: Activity,
  needs_look: AlertTriangle,
  highlights: Sparkles,
};

const SELECT =
  "order-4 h-10 rounded-(--input-radius) border border-border-strong bg-surface px-2 text-sm text-text";

/**
 * Builds or changes a dashboard. The canvas shows the real widgets drawn from the person's own data, so what they arrange is
 * what they will see. Only widget choices are saved; the server checks every one against the catalogue.
 */
export function DashboardBuilder({
  dashboardId,
  initial,
  canShare,
  canEdit,
  data,
  save,
  remove,
}: {
  dashboardId?: string;
  initial: { name: string; visibility: DashboardVisibility; widgets: WidgetConfig[] };
  /** Admins may share a new dashboard with the whole team. */
  canShare: boolean;
  canEdit: boolean;
  data: BusinessInsights;
  save: Action;
  remove?: Action;
}) {
  const nameId = useId();
  const [name, setName] = useState(initial.name);
  const [visibility, setVisibility] = useState<DashboardVisibility>(initial.visibility);
  const [widgets, setWidgets] = useState<WidgetConfig[]>(initial.widgets);
  const [picking, setPicking] = useState(initial.widgets.length === 0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [state, saveAction, saving] = useActionState(save, IDLE);
  const [deleteState, deleteAction, deleting] = useActionState(remove ?? save, IDLE);

  const update = (id: string, change: Partial<WidgetConfig>) =>
    setWidgets((list) => list.map((w) => (w.id === id ? normalizeWidget({ ...w, ...change }) : w)));
  const move = (index: number, by: -1 | 1) =>
    setWidgets((list) => {
      const to = index + by;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const [item] = next.splice(index, 1);
      if (item) next.splice(to, 0, item);
      return next;
    });
  const add = (type: WidgetType) => {
    setWidgets((list) => (list.length >= MAX_WIDGETS ? list : [...list, newWidget(type, list.map((w) => w.id))]));
    setPicking(false);
  };

  const error = state.status === "error" ? state : deleteState.status === "error" ? deleteState : null;
  const payload = JSON.stringify({ id: dashboardId, name, visibility, widgets });
  const nameOk = name.trim().length > 0 && name.trim().length <= MAX_NAME;

  return (
    <div className="flex flex-col gap-6">
      {error ? <Alert tone="danger">{error.message}</Alert> : null}
      {!canEdit ? (
        <Alert tone="info">This dashboard is shared with the team. Only an Admin can change it.</Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={nameId} className="text-sm font-medium">
              Dashboard name
            </label>
            <input
              id={nameId}
              value={name}
              maxLength={MAX_NAME}
              disabled={!canEdit}
              onChange={(e) => setName(e.target.value)}
              placeholder="For example: Daily check"
              className="h-(--input-height) max-w-md rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text disabled:opacity-60"
            />
          </div>

          {canShare && !dashboardId ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Who can see it</legend>
              {(
                [
                  { value: "private", label: "Only me", hint: "Nobody else sees this dashboard." },
                  {
                    value: "shared",
                    label: "Everyone with the stakeholder overview",
                    hint: "They can open it, but only Admins can change it.",
                  },
                ] as const
              ).map((o) => (
                <label
                  key={o.value}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-(--card-radius) border p-3",
                    visibility === o.value ? "border-primary bg-primary-soft" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={o.value}
                    checked={visibility === o.value}
                    onChange={() => setVisibility(o.value)}
                    className="mt-1 size-4 accent-(--color-primary)"
                  />
                  <span className="flex flex-col">
                    <span className="font-medium">{o.label}</span>
                    <span className="text-sm text-text-muted">{o.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="inline-flex items-center gap-2 text-sm text-text-muted">
              <Users className="size-4" aria-hidden="true" />
              {visibility === "shared" ? "Shared with everyone who has the stakeholder overview." : "Only you can see this dashboard."}
            </p>
          )}
        </CardContent>
      </Card>

      {canEdit ? (
        <section aria-labelledby="add-widget" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="add-widget" className="text-lg font-semibold">
              Widgets <span className="text-sm font-normal text-text-muted">({widgets.length} of {MAX_WIDGETS})</span>
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPicking((v) => !v)}
              disabled={widgets.length >= MAX_WIDGETS}
              aria-expanded={picking}
            >
              <Plus aria-hidden="true" />
              Add a widget
            </Button>
          </div>
          {picking ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {WIDGET_TYPES.map((type) => {
                const Icon = ICONS[type];
                return (
                  <li key={type}>
                    <button
                      type="button"
                      onClick={() => add(type)}
                      className="flex h-full w-full items-start gap-3 rounded-(--card-radius) border border-border bg-surface p-3 text-left transition-colors duration-(--duration-fast) hover:border-primary hover:bg-primary-soft"
                    >
                      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-(--radius-control) bg-primary-soft text-primary">
                        <Icon className="size-5" aria-hidden="true" />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium">{WIDGET_CATALOG[type].label}</span>
                        <span className="text-sm text-text-muted">{WIDGET_CATALOG[type].description}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}

      {widgets.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LayoutDashboard className="size-5 text-text-muted" aria-hidden="true" />
              Nothing here yet
            </CardTitle>
            <CardDescription>Add a widget to start building your dashboard.</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-6">
          {widgets.map((w, index) => {
            const entry = WIDGET_CATALOG[w.type];
            const Icon = ICONS[w.type];
            return (
              <section
                key={w.id}
                aria-label={entry.label}
                className={cn("flex min-w-0 flex-col overflow-hidden rounded-(--card-radius) border border-dashed border-border-strong", SIZE_CLASS[w.size])}
              >
                {canEdit ? (
                  <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-sunken px-3 py-2">
                    <span className="order-1 inline-flex min-w-0 flex-1 items-center gap-2 text-sm font-medium">
                      <Icon className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
                      <span className="truncate">{entry.label}</span>
                    </span>
                    {/* The label and the buttons share the first row; the choices wrap onto the next one. */}
                    <span aria-hidden="true" className="order-3 h-0 basis-full" />
                    {w.type === "kpi" ? (
                      <select
                        aria-label="Number"
                        value={w.metric ?? "sales"}
                        onChange={(e) => update(w.id, { metric: e.target.value })}
                        className={SELECT}
                      >
                        {KPI_METRICS.map((m) => (
                          <option key={m} value={m}>
                            {KPI_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {w.type === "trend" ? (
                      <>
                        <select aria-label="Show" value={w.metric ?? "sales"} onChange={(e) => update(w.id, { metric: e.target.value })} className={SELECT}>
                          <option value="sales">Sales</option>
                          <option value="orders">Orders</option>
                        </select>
                        <select
                          aria-label="Chart style"
                          value={w.shape ?? "area"}
                          onChange={(e) => update(w.id, { shape: e.target.value as (typeof TREND_SHAPES)[number] })}
                          className={SELECT}
                        >
                          <option value="area">Area</option>
                          <option value="bars">Bars</option>
                          <option value="line">Line</option>
                        </select>
                        <select
                          aria-label="Grouping"
                          value={w.split ?? "all"}
                          onChange={(e) => update(w.id, { split: e.target.value === "outlet" ? "outlet" : "all" })}
                          className={SELECT}
                        >
                          <option value="all">Together</option>
                          <option value="outlet">By outlet</option>
                        </select>
                      </>
                    ) : null}
                    {entry.sizes.length > 1 ? (
                      <select
                        aria-label="Width"
                        value={w.size}
                        onChange={(e) => update(w.id, { size: e.target.value as WidgetSize })}
                        className={SELECT}
                      >
                        {entry.sizes.map((s) => (
                          <option key={s} value={s}>
                            {SIZE_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <span className="order-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => move(index, -1)}
                        disabled={index === 0}
                        aria-label={`Move ${entry.label} earlier`}
                        className="flex size-9 items-center justify-center rounded-(--radius-control) text-text-muted hover:bg-surface hover:text-text disabled:opacity-40"
                      >
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, 1)}
                        disabled={index === widgets.length - 1}
                        aria-label={`Move ${entry.label} later`}
                        className="flex size-9 items-center justify-center rounded-(--radius-control) text-text-muted hover:bg-surface hover:text-text disabled:opacity-40"
                      >
                        <ArrowDown className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setWidgets((list) => list.filter((x) => x.id !== w.id))}
                        aria-label={`Remove ${entry.label}`}
                        className="flex size-9 items-center justify-center rounded-(--radius-control) text-danger hover:bg-surface"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                ) : null}
                {/* A preview only: it is drawn from real data but cannot be clicked, so arranging never acts on an outlet. */}
                <div inert className="min-w-0 flex-1 p-2">
                  <WidgetView widget={w} data={data} openable={[]} animate={false} />
                </div>
              </section>
            );
          })}
        </div>
      )}

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-(--card-radius) border border-border bg-surface p-3 shadow-float md:bottom-4">
        {canEdit ? (
          <form action={saveAction}>
            <input type="hidden" name="payload" value={payload} />
            <Button type="submit" disabled={!nameOk || saving}>
              {saving ? "Saving" : dashboardId ? "Save changes" : "Create dashboard"}
            </Button>
          </form>
        ) : null}
        <Button asChild variant="ghost">
          <Link href={dashboardId ? `/app/business?d=${dashboardId}` : "/app/business"}>{canEdit ? "Cancel" : "Back"}</Link>
        </Button>
        {dashboardId && canEdit && remove ? (
          <form action={deleteAction} className="ml-auto flex items-center gap-2">
            <input type="hidden" name="id" value={dashboardId} />
            {confirmDelete ? (
              <>
                <span className="text-sm text-text-muted">Delete this dashboard for good?</span>
                <Button type="submit" variant="danger" size="sm" disabled={deleting}>
                  Yes, delete
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden="true" />
                Delete
              </Button>
            )}
          </form>
        ) : null}
      </div>
    </div>
  );
}
