import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/state-panels";
import { OrderingForm } from "@/components/staff/ordering-form";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { getOutletSettings } from "@/modules/outlets";
import { resolveActiveOutlet } from "../../../active-outlet";
import { saveOrderingAction } from "../actions";

export const metadata: Metadata = { title: "Ordering settings" };
export const dynamic = "force-dynamic";

export default async function OrderingSettingsPage() {
  const ctx = await requireTenantContext();
  const { active, outlets } = await resolveActiveOutlet(ctx);
  if (!active) return <EmptyState title="No outlet to show" body="Your access does not include any outlet. Ask an Admin to update it." />;
  const view = await getOutletSettings(ctx, active.id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Ordering{outlets.length > 1 ? `: ${active.name}` : ""}</CardTitle>
        <CardDescription>How new orders from guests are handled. Changes apply to new orders only.</CardDescription>
      </CardHeader>
      <CardContent>
        <OrderingForm
          key={active.id}
          action={saveOrderingAction}
          branchId={active.id}
          canEdit={canAdminOnly(ctx, "settings.ordering")}
          initial={view.settings}
          waitingOrders={view.waitingOrders}
        />
      </CardContent>
    </Card>
  );
}
