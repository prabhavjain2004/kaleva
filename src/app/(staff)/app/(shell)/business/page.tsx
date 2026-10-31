import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { InsightsBoard } from "@/components/staff/insights/insights-board";
import { InsightsFilters } from "@/components/staff/insights/insights-filters";
import { can, requireTenantContext } from "@/modules/access";
import { getBusinessInsights } from "@/modules/reports";

export const metadata: Metadata = { title: "Stakeholder overview" };
export const dynamic = "force-dynamic";

/**
 * The stakeholder overview (braindump A140): every outlet the person looks over on one screen, for any period, as numbers,
 * charts and tables. It only reads. Confirming orders, the kitchen and billing stay on each outlet's own screens, so someone who
 * can only read reports cannot act from here. Admins see it first; anyone else sees it when their access level holds it.
 */
export default async function BusinessPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; outlets?: string }>;
}) {
  const ctx = await requireTenantContext();
  const q = await searchParams;
  const branchIds = (q.outlets ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);
  const data = await getBusinessInsights(ctx, { preset: q.period, from: q.from, to: q.to, branchIds });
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stakeholder overview"
        description={
          data.outlets.length === 1
            ? `How ${data.outlets[0]?.name ?? "your outlet"} is doing.`
            : `How your ${data.outlets.length} outlets are doing, together and side by side.`
        }
      />
      <InsightsFilters
        preset={data.period.preset}
        from={data.period.from}
        to={data.period.to}
        available={data.available}
        selected={picked}
      />
      <InsightsBoard data={data} openable={openable} />
    </div>
  );
}
