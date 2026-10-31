import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { DashboardBuilder } from "@/components/staff/insights/dashboard-builder";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { starterWidgets } from "@/modules/dashboards";
import { getBusinessInsights } from "@/modules/reports";
import { saveDashboardAction } from "../../actions";

export const metadata: Metadata = { title: "New dashboard" };
export const dynamic = "force-dynamic";

export default async function NewDashboardPage() {
  const ctx = await requireTenantContext();
  const data = await getBusinessInsights(ctx, { preset: "7d" });
  if (data.available.length === 0) return <NoAccess area="the stakeholder overview" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New dashboard"
        description="Choose what you want to see first. You can change it any time."
      />
      <DashboardBuilder
        initial={{ name: "", visibility: "private", widgets: starterWidgets() }}
        canShare={canAdminOnly(ctx, "dashboards.manage")}
        canEdit
        data={data}
        save={saveDashboardAction}
      />
    </div>
  );
}
