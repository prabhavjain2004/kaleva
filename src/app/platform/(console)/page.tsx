import Link from "next/link";
import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page";
import { ActivityList } from "@/components/platform/activity-list";
import { formatPaise } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { getPlatformOverview, subscriptionWord, type AttentionRow } from "@/modules/platform";

export const metadata: Metadata = {
  title: "Overview | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

function Stat({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
}) {
  const body = (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base font-medium text-text-muted">{label}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <p className="font-mono text-3xl tabular">{value}</p>
        {hint ? <p className="text-sm text-text-muted">{hint}</p> : null}
      </CardContent>
    </Card>
  );
  return href ? (
    <Link
      href={href}
      className="block rounded-(--card-radius) focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {body}
    </Link>
  ) : (
    body
  );
}

/** Horizontal bars with the number beside each, so the figure is readable without relying on the bar length. */
function Bars({ rows }: { rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (rows.length === 0) return <p className="text-sm text-text-muted">Nothing to show yet.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span>{r.label}</span>
            <span className="font-mono tabular">{r.count}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-sunken" aria-hidden="true">
            <div
              className="h-2 rounded-full bg-primary"
              style={{ width: `${(r.count / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Attention({ title, rows, empty }: { title: string; rows: AttentionRow[]; empty: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <Link
                href={`/platform/restaurants/${r.id}`}
                className="font-medium underline underline-offset-4"
              >
                {r.name}
              </Link>
              <span className="text-right text-text-muted">
                {r.detail}
                {r.at ? ` · ${formatInZone(r.at, undefined, { dateStyle: "medium" })}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The platform at a glance: how many restaurants, what they pay, what needs attention and what the team did lately. */
export default async function PlatformOverviewPage() {
  const o = await getPlatformOverview();
  const r = o.restaurants;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Overview"
        description="How the business is doing across every restaurant. Restaurant data itself stays private unless you open support access."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Restaurants"
          value={r.total}
          hint={`${r.active} active · ${r.suspended} suspended${r.pendingDeletion ? ` · ${r.pendingDeletion} leaving` : ""}`}
          href="/platform/restaurants"
        />
        <Stat
          label="New restaurants"
          value={r.newThisWeek}
          hint={`this week · ${r.newThisMonth} in the last 30 days`}
        />
        <Stat
          label="Revenue per 30 days"
          value={formatPaise(o.mrrPaise)}
          hint="Outlets that are paid up, at today's prices, tax included"
        />
        <Stat label="Orders this month" value={o.ordersThisMonth} hint="Across every restaurant" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Needs attention</CardTitle>
            <CardDescription>Payments that are late and trials about to end.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <Attention
              title="Payment overdue"
              rows={o.needsPayment}
              empty="No restaurant is behind on payment."
            />
            <Attention
              title="Trials ending in the next 7 days"
              rows={o.trialsEndingSoon}
              empty="No trial ends this week."
            />
            {o.openSupportGrants > 0 ? (
              <p className="text-sm">
                <span className="font-medium">{o.openSupportGrants}</span> support access{" "}
                {o.openSupportGrants === 1 ? "window is" : "windows are"} open right now.{" "}
                <Link
                  href="/platform/activity?action=support_access.granted"
                  className="underline underline-offset-4"
                >
                  See who opened them
                </Link>
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Subscriptions</CardTitle>
            <CardDescription>
              By state, and by plan for restaurants still using the product.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <Bars
              rows={o.subscriptionsByStatus.map((s) => ({
                label: subscriptionWord(s.status),
                count: s.count,
              }))}
            />
            <div className="border-t border-border pt-4">
              <h3 className="pb-3 text-sm font-semibold">By product</h3>
              <Bars rows={o.restaurantsByPlan.map((p) => ({ label: p.name, count: p.count }))} />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>
            What the platform team did lately.{" "}
            <Link href="/platform/activity" className="underline underline-offset-4">
              See everything
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActivityList rows={o.recentActivity} />
        </CardContent>
      </Card>
    </div>
  );
}
