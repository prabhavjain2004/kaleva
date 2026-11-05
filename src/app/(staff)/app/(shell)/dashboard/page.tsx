// Loading the menu module registers the "Menu" item of the setup checklist.
import "@/modules/menu";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, Bell, CookingPot, Hourglass, Plus, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page";
import { LiveRefresh } from "@/components/staff/live-refresh";
import { OpenNowCard } from "@/components/staff/open-now-card";
import { ServiceAlertsStrip } from "@/components/staff/service-alerts-strip";
import { TrialWelcome } from "@/components/staff/plan-status";
import { SetupChecklist } from "@/components/staff/setup-checklist";
import { can, reachableBranchIds, requireTenantContext } from "@/modules/access";
import { getOnboarding, getSetupChecklist } from "@/modules/onboarding";
import { getSubscriptionBanner } from "@/modules/subscriptions";
import { canChangeHours, getOpenNowState } from "@/modules/outlets";
import {
  getTableBoard,
  listBranchOrders,
  listPendingOrders,
  listServiceRequests,
  listTickets,
} from "@/modules/orders";
import { getUnpaidClosuresReport } from "@/modules/reports";
import { listBranchesInScope, readOrganization } from "@/modules/tenancy";
import { businessDate as businessDateAt, formatInZone } from "@/lib/time";
import { UnpaidClosures } from "@/components/staff/unpaid-closures";
import { publicPageUrl } from "@/lib/public-url";
import { setOpenNowAction } from "../settings/actions";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await requireTenantContext();
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const sees = ctx.kind === "admin" || can(ctx, "settings.view");
  const { active } = await resolveActiveOutlet(ctx);

  const [org, outlets, checklist, onboarding, plan] = await Promise.all([
    readOrganization(scope),
    listBranchesInScope(scope),
    sees ? getSetupChecklist(ctx) : Promise.resolve(null),
    ctx.kind === "admin" ? getOnboarding(ctx) : Promise.resolve(null),
    // Only the owner side sees the plan. A lookup that fails must never take the overview down.
    ctx.kind === "admin" ? getSubscriptionBanner(ctx).catch(() => null) : Promise.resolve(null),
  ]);

  const canViewRequests = active ? can(ctx, "service.requests.view", { branchId: active.id }) : false;
  const canRespondRequests = active ? can(ctx, "service.requests.respond", { branchId: active.id }) : false;
  const canViewOrders = active ? can(ctx, "orders.view", { branchId: active.id }) : false;
  const canViewTickets = active ? can(ctx, "tickets.view", { branchId: active.id }) : false;
  const canViewSessions = active ? can(ctx, "sessions.view", { branchId: active.id }) : false;
  const canCreateOrder = active ? can(ctx, "orders.create", { branchId: active.id }) : false;

  const canOpenNow = active ? canChangeHours(ctx, active.id) : false;
  const [openNow, serviceRequests, pendingOrders, todaysOrders, tickets, tableBoard] = await Promise.all([
    active && canOpenNow ? getOpenNowState(ctx, active.id) : Promise.resolve(null),
    active && canViewRequests ? listServiceRequests(ctx, active.id) : Promise.resolve([]),
    active && canViewOrders ? listPendingOrders(ctx, active.id) : Promise.resolve([]),
    active && canViewOrders ? listBranchOrders(ctx, active.id) : Promise.resolve(null),
    active && canViewTickets ? listTickets(ctx, active.id) : Promise.resolve([]),
    active && canViewSessions ? getTableBoard(ctx, active.id) : Promise.resolve([]),
  ]);

  const inKitchenCount = tickets.filter((t) => t.status === "preparing").length;
  const readyCount = tickets.filter((t) => t.status === "ready").length;
  const tablesInUse = tableBoard.filter((t) => t.status === "ordering" || t.status === "bill_requested").length;
  const unroutedTickets = tickets.filter((t) => !t.stationId);
  const lateOrders = pendingOrders.filter((o) => o.isLate);

  // Managers are told when a table was closed with money unpaid today (issue #74): people who may see reports and close tables.
  const unpaidToday =
    active && can(ctx, "reports.view", { branchId: active.id }) && can(ctx, "sessions.close", { branchId: active.id })
      ? await getUnpaidClosuresReport(ctx, {
          branchId: active.id,
          from: businessDateAt(new Date(), active.timezone, active.businessDayCutoff),
          to: businessDateAt(new Date(), active.timezone, active.businessDayCutoff),
        })
      : null;

  const hasOperations = active && (canViewOrders || canViewTickets || canViewSessions || canViewRequests);

  return (
    <div className="flex flex-col gap-6">
      {/* New waiter calls, bill requests and orders show up without a reload. */}
      {hasOperations && active ? <LiveRefresh branchId={active.id} /> : null}
      <PageHeader
        title={org?.name ?? "Overview"}
        description={active ? `Today at ${active.name}.` : "Today at a glance."}
        actions={
          <>
            {canCreateOrder ? (
              <Button asChild>
                <Link href="/app/orders/new">
                  <Plus aria-hidden="true" />
                  New order
                </Link>
              </Button>
            ) : null}
            {onboarding && !onboarding.completed ? (
              <Button asChild variant={canCreateOrder ? "outline" : "primary"}>
                <Link href="/app/setup">Continue setup</Link>
              </Button>
            ) : null}
          </>
        }
      />

      {/* The free trial, while there is plenty of time left. Closer to the end the banner above every screen takes over. */}
      {plan && plan.mode === "full" && plan.inTrial && plan.at && plan.daysLeft !== null && plan.daysLeft > 7 ? (
        <TrialWelcome
          daysLeft={plan.daysLeft}
          endsAt={formatInZone(plan.at, undefined, { dateStyle: "medium", timeStyle: "short" })}
        />
      ) : null}

      {/* Waiter calls & bill requests top strip (UX_5.4.1) */}
      {serviceRequests.length > 0 ? (
        <ServiceAlertsStrip requests={serviceRequests} canRespond={canRespondRequests} />
      ) : null}

      {/* The Open now switch, for Admins and managers (people who may change opening hours). */}
      {active && openNow ? (
        <OpenNowCard branchId={active.id} outletName={outlets.length > 1 ? active.name : undefined} state={openNow} action={setOpenNowAction} />
      ) : null}

      {/* Operational Overview Counts (UX_5.4.2) */}
      {hasOperations ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Card className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <Hourglass className="size-3.5 text-state-queued" />
                <span>Orders today</span>
              </CardDescription>
              <CardTitle className="text-3xl font-bold">{todaysOrders?.todayCount ?? 0}</CardTitle>
            </CardHeader>
            <CardContent>
              <Link
                href="/app/orders"
                className="text-xs font-semibold text-primary underline underline-offset-2 hover:opacity-80"
              >
                See all orders →
              </Link>
            </CardContent>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <CookingPot className="size-3.5 text-state-preparing" />
                <span>Cooking now</span>
              </CardDescription>
              <CardTitle className="text-3xl font-bold">{inKitchenCount}</CardTitle>
            </CardHeader>
            <CardContent>
              <Link
                href="/app/kitchen"
                className="text-xs font-semibold text-primary underline underline-offset-2 hover:opacity-80"
              >
                Open kitchen →
              </Link>
            </CardContent>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <Utensils className="size-3.5 text-state-ready" />
                <span>Ready to serve</span>
              </CardDescription>
              <CardTitle className="text-3xl font-bold">{readyCount}</CardTitle>
            </CardHeader>
            <CardContent>
              <Link
                href="/app/kitchen"
                className="text-xs font-semibold text-primary underline underline-offset-2 hover:opacity-80"
              >
                View ready →
              </Link>
            </CardContent>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <Bell className="size-3.5 text-primary" />
                <span>Tables in use</span>
              </CardDescription>
              <CardTitle className="text-3xl font-bold">{tablesInUse}</CardTitle>
            </CardHeader>
            <CardContent>
              <Link
                href="/app/tables"
                className="text-xs font-semibold text-primary underline underline-offset-2 hover:opacity-80"
              >
                Floor board →
              </Link>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {unpaidToday && unpaidToday.count > 0 ? (
        <Card className="border-state-late/40 bg-state-late/5">
          <CardContent className="p-4">
            <UnpaidClosures report={unpaidToday} heading="Closed with money unpaid today" />
          </CardContent>
        </Card>
      ) : null}

      {/* Exceptions Queue (UX_5.4.2) */}
      {unroutedTickets.length > 0 || lateOrders.length > 0 ? (
        <Card className="border-state-late/40 bg-state-late/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-state-late">
              <AlertCircle className="size-4" />
              <span>Items needing manager attention</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {unroutedTickets.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded bg-surface p-2.5 text-sm"
              >
                <span>
                  Ticket #{t.orderNumber} for {t.tableLabel} has no assigned counter.
                </span>
                <Link
                  href="/app/kitchen"
                  className="font-semibold text-xs text-primary underline underline-offset-2"
                >
                  Assign counter
                </Link>
              </div>
            ))}
            {lateOrders.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between rounded bg-surface p-2.5 text-sm"
              >
                <span>
                  Order #{o.orderNumber} at {o.tableLabel} is waiting confirmation ({o.ageMinutes}m).
                </span>
                <Link
                  href="/app/orders"
                  className="font-semibold text-xs text-primary underline underline-offset-2"
                >
                  Review now
                </Link>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {checklist ? (
        <SetupChecklist
          checklist={checklist}
          pageUrl={checklist.handle ? publicPageUrl(checklist.handle) : null}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{outlets.length === 1 ? "Outlet" : "Outlets"}</CardTitle>
            <CardDescription>Where your guests are served.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-1">
              {outlets.map((o) => (
                <li key={o.id}>{o.name}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
        {can(ctx, "staff.view") ? (
          <Card>
            <CardHeader>
              <CardTitle>Team</CardTitle>
              <CardDescription>Invite people and decide what they can do.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/app/team" className="font-medium text-primary underline underline-offset-4">
                Open team
              </Link>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
