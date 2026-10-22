import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { EmptyState } from "@/components/shared/state-panels";
import { can, requireTenantContext } from "@/modules/access";
import { listStations } from "@/modules/stations";
import { resolveActiveOutlet } from "../../../active-outlet";
import { createStationAction, deleteStationAction, renameStationAction } from "../actions";

export const metadata: Metadata = { title: "Kitchen counters" };
export const dynamic = "force-dynamic";

export default async function CountersPage() {
  const ctx = await requireTenantContext();
  const { active, outlets } = await resolveActiveOutlet(ctx);
  if (!active) return <EmptyState title="No outlet to show" body="Your access does not include any outlet. Ask an Admin to update it." />;
  const counters = await listStations(ctx, active.id);
  const canManage = can(ctx, "settings.manage", { branchId: active.id });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Kitchen counters{outlets.length > 1 ? `: ${active.name}` : ""}</CardTitle>
        <CardDescription>Orders go to the counter that prepares each item. Choose a counter for each item in the menu builder. The main counter cannot be removed.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ul className="flex flex-col divide-y divide-border rounded-(--card-radius) border border-border">
          {counters.map((c) => (
            <li key={c.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {canManage ? (
                  <ActionForm action={renameStationAction} submit="Rename" pending="Saving" className="flex-row items-end gap-2">
                    <input type="hidden" name="stationId" value={c.id} />
                    <TextField name="name" label="Counter name" defaultValue={c.name} className="min-w-0 flex-1" />
                  </ActionForm>
                ) : (
                  <p className="font-medium">{c.name}</p>
                )}
                <p className="text-sm text-text-muted">
                  Code: <span className="font-mono">{c.key}</span> {c.isDefault ? <Badge tone="primary">Main counter</Badge> : null}
                </p>
              </div>
              {canManage && !c.isDefault ? (
                <ActionForm action={deleteStationAction} submit="Remove" pending="Removing" submitVariant="outline">
                  <input type="hidden" name="stationId" value={c.id} />
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
        {canManage ? (
          <ActionForm action={createStationAction} submit="Add counter" pending="Adding">
            <input type="hidden" name="branchId" value={active.id} />
            <TextField name="name" label="New counter" placeholder="Bar" hint="For example Bar, Tandoor or Desserts." required />
          </ActionForm>
        ) : null}
      </CardContent>
    </Card>
  );
}
