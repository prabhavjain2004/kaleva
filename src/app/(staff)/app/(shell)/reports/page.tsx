import { businessDate as businessDateAt } from "@/lib/time";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { ReportsDashboard } from "@/components/staff/reports-dashboard";
import { can, requireTenantContext } from "@/modules/access";
import {
  getDailyCloseStatus,
  getDiscountsAndVoidsReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  getUnpaidClosuresReport,
} from "@/modules/reports";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Reports & Daily Operations" };
export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; from?: string; to?: string; tab?: string }>;
}) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Reports" />;

  if (!can(ctx, "reports.view", { branchId: active.id })) {
    return <NoAccess area="Reports" />;
  }

  const { date: dateQuery, from: fromQuery, to: toQuery } = await searchParams;
  // The outlet's own business day, not the server's calendar day (Tech_7.1.3).
  const today = businessDateAt(new Date(), active.timezone, active.businessDayCutoff);
  const businessDate = dateQuery ?? today;
  const from = fromQuery ?? today;
  const to = toQuery ?? today;

  const [overview, items, payments, discounts, unpaid, unpaidDay, dailyClose] = await Promise.all([
    getOverviewReport(ctx, { branchId: active.id, from, to }),
    getItemPerformanceReport(ctx, { branchId: active.id, from, to }),
    getPaymentMethodsReport(ctx, { branchId: active.id, from, to }),
    getDiscountsAndVoidsReport(ctx, { branchId: active.id, from, to }),
    getUnpaidClosuresReport(ctx, { branchId: active.id, from, to }),
    getUnpaidClosuresReport(ctx, { branchId: active.id, from: businessDate, to: businessDate }),
    getDailyCloseStatus(ctx, active.id, businessDate),
  ]);

  const isAdmin = ctx.kind === "admin";
  const canExport = can(ctx, "reports.export", { branchId: active.id });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Daily Operations"
        description={`Sales analytics, payment breakdowns, and formal daily closing for ${active.name}.`}
      />

      <ReportsDashboard
        branchId={active.id}
        branchName={active.name}
        isAdmin={isAdmin}
        canExport={canExport}
        initialOverview={overview}
        initialItems={items}
        initialPayments={payments}
        initialDiscounts={discounts}
        initialUnpaid={unpaid}
        initialUnpaidDay={unpaidDay}
        initialDailyClose={dailyClose}
        initialDate={businessDate}
        initialFrom={from}
        initialTo={to}
        today={today}
      />
    </div>
  );
}
