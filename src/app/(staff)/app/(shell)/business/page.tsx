import type { Metadata } from "next";
import Link from "next/link";
import { LayoutDashboard, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { InsightsBoard } from "@/components/staff/insights/insights-board";
import { InsightsFilters } from "@/components/staff/insights/insights-filters";
import { DashboardCanvas } from "@/components/staff/insights/widget-view";
import { cn } from "@/lib/cn";
import { can, requireTenantContext } from "@/modules/access";
import { listDashboards } from "@/modules/dashboards";
import { getBusinessInsights } from "@/modules/reports";

export const metadata: Metadata = { title: "Stakeholder overview" };
export const dynamic = "force-dynamic";

type Query = { period?: string; from?: string; to?: string; outlets?: string; d?: string };

/**
 * The stakeholder overview (braindump A140): every outlet the person looks over on one screen, for any period, as numbers,
 * charts and tables. It only reads. Confirming orders, the kitchen and billing stay on each outlet's own screens, so someone who
 * can only read reports cannot act from here. Admins see it first; anyone else sees it when their access level holds it.
 *
 * Next to the standard overview sit custom dashboards (braindump A141): the same data, arranged as the person or an Admin chose.
 */
export default async function BusinessPage({ searchParams }: { searchParams: Promise<Query> }) {
  const ctx = await requireTenantContext();
  const q = await searchParams;
  const branchIds = (q.outlets ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);
  const [data, dashboards] = await Promise.all([
    getBusinessInsights(ctx, { preset: q.period, from: q.from, to: q.to, branchIds }),
    listDashboards(ctx).catch(() => []),
  ]);
  if (data.available.length === 0) return <NoAccess area="the stakeholder overview" />;

  // "Open outlet" only for outlets where the person can work the floor.
  const openable = data.available
    .filter(
      (o) =>
        ctx.kind === "admin" ||
        can(ctx, "orders.view", { branchId: o.branchId }) ||
        can(ctx, "tickets.view", { branchId: o.branchId }) ||
        can(ctx, "sessions.view", { branchId: o.branchId }),
    )
    .map((o) => o.branchId);
  const picked = data.outlets.length === data.available.length ? [] : data.outlets.map((o) => o.branchId);

  const current = dashboards.find((d) => d.id === q.d) ?? null;
  // Tabs keep the period and the outlets, so switching dashboards compares like with like.
  const keep = new URLSearchParams();
  if (q.period) keep.set("period", q.period);
  if (q.from) keep.set("from", q.from);
  if (q.to) keep.set("to", q.to);
  if (q.outlets) keep.set("outlets", q.outlets);
  const href = (d?: string) => {
    const p = new URLSearchParams(keep);
    if (d) p.set("d", d);
    const s = p.toString();
    return s ? `/app/business?${s}` : "/app/business";
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={current ? current.name : "Stakeholder overview"}
        description={
          current
            ? current.visibility === "shared"
              ? "A dashboard shared with the team."
              : "Your own dashboard."
            : data.outlets.length === 1
              ? `How ${data.outlets[0]?.name ?? "your outlet"} is doing.`
              : `How your ${data.outlets.length} outlets are doing, together and side by side.`
        }
        actions={
          current?.canEdit ? (
            <Button asChild variant="outline">
              <Link href={`/app/business/dashboards/${current.id}`}>
                <Pencil aria-hidden="true" />
                Edit dashboard
              </Link>
            </Button>
          ) : null
        }
      />

      <nav aria-label="Dashboards" className="-mt-2 flex flex-wrap items-center gap-2">
        {[{ id: undefined, name: "Overview" }, ...dashboards].map((d) => {
          const on = (d.id ?? null) === (current?.id ?? null);
          return (
            <Link
              key={d.id ?? "overview"}
              href={href(d.id)}
              aria-current={on ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-(--chip-radius) border px-3.5 text-sm font-medium transition-colors duration-(--duration-fast)",
                on ? "border-transparent bg-text text-surface" : "border-border bg-surface text-text hover:bg-surface-sunken",
              )}
            >
              {d.id ? <LayoutDashboard className="size-4" aria-hidden="true" /> : null}
              {d.name}
            </Link>
          );
        })}
        <Link
          href="/app/business/dashboards/new"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-(--chip-radius) border border-dashed border-border-strong px-3.5 text-sm font-medium text-text-muted hover:bg-surface-sunken hover:text-text"
        >
          <Plus className="size-4" aria-hidden="true" />
          New dashboard
        </Link>
      </nav>

      <InsightsFilters
        preset={data.period.preset}
        from={data.period.from}
        to={data.period.to}
        available={data.available}
        selected={picked}
      />

      {current ? (
        current.widgets.length === 0 ? (
          <EmptyState
            icon={LayoutDashboard}
            title="This dashboard is empty"
            body="Add widgets to show what matters to you."
            action={
              current.canEdit ? (
                <Button asChild>
                  <Link href={`/app/business/dashboards/${current.id}`}>Add widgets</Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <DashboardCanvas widgets={current.widgets} data={data} openable={openable} />
        )
      ) : (
        <InsightsBoard data={data} openable={openable} />
      )}
    </div>
  );
}
