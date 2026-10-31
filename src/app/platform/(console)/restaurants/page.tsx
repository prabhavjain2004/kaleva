import Link from "next/link";
import type { Metadata } from "next";
import { Building2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/state-panels";
import { PageHeader } from "@/components/shared/page";
import { OpenAccessDialog } from "@/components/platform/open-access-dialog";
import { SuspendTenantDialog, ReactivateTenantDialog } from "@/components/platform/suspend-dialog";
import { listRestaurants, subscriptionWord, type RestaurantRow } from "@/modules/platform";
import { formatInZone } from "@/lib/time";
import { openAccessAction, suspendTenantAction, reactivateTenantAction } from "../../actions";

export const metadata: Metadata = {
  title: "Restaurants | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "pending_deletion", label: "Pending deletion" },
] as const;

const SUBSCRIPTION_FILTERS = [
  { value: "", label: "Any subscription" },
  { value: "trial", label: "On trial" },
  { value: "active", label: "Paying" },
  { value: "past_due", label: "Payment overdue" },
  { value: "grace", label: "In grace period" },
  { value: "expired", label: "Trial ended" },
  { value: "cancelled", label: "Cancelled" },
] as const;

function statusBadge(status: string) {
  const tone = status === "active" ? "success" : status === "suspended" ? "danger" : "warning";
  const label =
    status === "active" ? "Active" : status === "suspended" ? "Suspended" : "Pending deletion";
  return <Badge tone={tone}>{label}</Badge>;
}

function subscriptionCell(r: RestaurantRow) {
  if (!r.subscriptionStatus) return <span className="text-text-muted">No subscription</span>;
  const trouble = ["past_due", "grace", "suspended", "expired"].includes(r.subscriptionStatus);
  const when =
    r.subscriptionStatus === "trial" && r.trialEndsAt
      ? `ends ${formatInZone(r.trialEndsAt, undefined, { dateStyle: "medium" })}`
      : r.subscriptionStatus === "active" && r.periodEnd
        ? `renews ${formatInZone(r.periodEnd, undefined, { dateStyle: "medium" })}`
        : null;
  return (
    <div className="flex flex-col gap-0.5">
      <Badge tone={trouble ? "warning" : "neutral"} className="w-fit">
        {subscriptionWord(r.subscriptionStatus)}
      </Badge>
      {when ? <span className="text-xs text-text-muted">{when}</span> : null}
    </div>
  );
}

/** The restaurant directory: search, filter, plan and payment state at a glance, and the audited actions (Tech_8.1.1, UX_8.1.2). */
export default async function PlatformRestaurantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; subscription?: string }>;
}) {
  const { q = "", status = "", subscription = "" } = await searchParams;
  const all = await listRestaurants({ q });
  const rows = all.filter(
    (r) =>
      (!status || r.status === status) && (!subscription || r.subscriptionStatus === subscription),
  );
  const filtering = Boolean(q || status || subscription);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Restaurants"
        description="Every restaurant with its plan and payment state. Open one to manage its plan or trial, or to look inside with a reason."
      />

      <form method="get" className="flex flex-wrap items-end gap-3" role="search">
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm font-medium sm:max-w-sm">
          Search by name
          <span className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Restaurant name"
              className="h-10 w-full rounded-(--button-radius) border border-border-strong bg-surface pr-3 pl-9 text-base font-normal"
            />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Status
          <select
            name="status"
            defaultValue={status}
            className="h-10 rounded-(--button-radius) border border-border-strong bg-surface px-3 text-base font-normal"
          >
            {STATUS_FILTERS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Subscription
          <select
            name="subscription"
            defaultValue={subscription}
            className="h-10 rounded-(--button-radius) border border-border-strong bg-surface px-3 text-base font-normal"
          >
            {SUBSCRIPTION_FILTERS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">Apply</Button>
        {filtering ? (
          <Button asChild variant="ghost">
            <Link href="/platform/restaurants">Clear</Link>
          </Button>
        ) : null}
      </form>

      <p className="text-sm text-text-muted" aria-live="polite">
        {rows.length} of {all.length} {all.length === 1 ? "restaurant" : "restaurants"}
      </p>

      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No restaurants match"
            body={
              filtering
                ? "Try a different search or clear the filters."
                : "No restaurant has signed up yet."
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Restaurant</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Plan</TableHead>
                <TableHead className="hidden sm:table-cell">Subscription</TableHead>
                <TableHead className="hidden lg:table-cell">Orders this month</TableHead>
                <TableHead className="hidden lg:table-cell">Joined</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const over = r.orderLimit !== null && r.ordersThisMonth > r.orderLimit;
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/platform/restaurants/${r.id}`}
                        className="underline underline-offset-4"
                      >
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell>{statusBadge(r.status)}</TableCell>
                    <TableCell className="hidden md:table-cell">{r.planName ?? "None"}</TableCell>
                    <TableCell className="hidden sm:table-cell">{subscriptionCell(r)}</TableCell>
                    <TableCell className="hidden font-mono tabular lg:table-cell">
                      {r.ordersThisMonth}
                      {r.orderLimit !== null ? (
                        <span className="text-text-muted"> / {r.orderLimit}</span>
                      ) : null}
                      {over ? (
                        <Badge tone="warning" className="ml-2 font-sans">
                          Over plan
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden text-text-muted lg:table-cell">
                      {formatInZone(r.createdAt, undefined, { dateStyle: "medium" })}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-2">
                        {r.status === "active" ? (
                          <SuspendTenantDialog
                            action={suspendTenantAction}
                            organizationId={r.id}
                            restaurantName={r.name}
                          />
                        ) : r.status === "suspended" ? (
                          <ReactivateTenantDialog
                            action={reactivateTenantAction}
                            organizationId={r.id}
                            restaurantName={r.name}
                          />
                        ) : null}
                        <OpenAccessDialog
                          action={openAccessAction}
                          organizationId={r.id}
                          name={r.name}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
