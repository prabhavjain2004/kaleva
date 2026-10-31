import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { DashboardBuilder } from "@/components/staff/insights/dashboard-builder";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { getDashboard } from "@/modules/dashboards";
import { getBusinessInsights } from "@/modules/reports";
import { deleteDashboardAction, saveDashboardAction } from "../../actions";

export const metadata: Metadata = { title: "Edit dashboard" };
export const dynamic = "force-dynamic";

export default async function EditDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireTenantContext();
  const { id } = await params;
  const dashboard = await getDashboard(ctx, id).catch(() => null);
  if (!dashboard) notFound();
  const data = await getBusinessInsights(ctx, { preset: "7d" });
  if (data.available.length === 0) return <NoAccess area="the stakeholder overview" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={dashboard.canEdit ? "Edit dashboard" : dashboard.name}
        description={dashboard.canEdit ? "Rearrange, add or remove widgets. The preview uses your last 7 days." : undefined}
      />
      <DashboardBuilder
        dashboardId={dashboard.id}
        initial={{ name: dashboard.name, visibility: dashboard.visibility, widgets: dashboard.widgets }}
        canShare={canAdminOnly(ctx, "dashboards.manage")}
        canEdit={dashboard.canEdit}
        data={data}
        save={saveDashboardAction}
        remove={deleteDashboardAction}
      />
    </div>
  );
}
