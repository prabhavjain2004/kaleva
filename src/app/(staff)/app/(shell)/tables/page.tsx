import type { Metadata } from "next";
import { Download, Printer, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { AddTablesDialog, TableTile } from "@/components/staff/tables-ui";
import { can, requireTenantContext } from "@/modules/access";
import { listAreas, listTables } from "@/modules/tables";
import { resolveActiveOutlet } from "../../active-outlet";
import { addTablesAction, createAreaAction, deleteAreaAction, revokeQrAction, rotateQrAction, updateTableAction } from "./actions";

export const metadata: Metadata = { title: "Tables" };
export const dynamic = "force-dynamic";

export default async function TablesPage() {
  const ctx = await requireTenantContext();
  const { active, outlets } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Tables" />;
  if (!can(ctx, "tables.view", { branchId: active.id }) && !can(ctx, "sessions.view", { branchId: active.id })) return <NoAccess area="Tables" />;
  const canManage = can(ctx, "tables.manage", { branchId: active.id });
  const canQr = can(ctx, "qr.manage", { branchId: active.id });
  const [areas, tables] = await Promise.all([listAreas(ctx, active.id), listTables(ctx, active.id)]);
  const areaChoices = areas.map((a) => ({ id: a.id, name: a.name }));
  const groups = [
    ...areas.map((a) => ({ id: a.id, name: a.name, tables: tables.filter((t) => t.areaId === a.id) })),
    { id: "none", name: areas.length > 0 ? "No area" : "", tables: tables.filter((t) => !t.areaId || !areas.some((a) => a.id === t.areaId)) },
  ].filter((g) => g.tables.length > 0 || g.id !== "none");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tables"
        description={outlets.length > 1 ? `Tables and QR codes at ${active.name}.` : "Your tables and the QR code guests scan at each one."}
        actions={
          <>
            {canQr && tables.length > 0 ? (
              <>
                <Button asChild variant="outline">
                  <a href="/app/tables/print" target="_blank" rel="noreferrer">
                    <Printer aria-hidden="true" />
                    Print all QR codes
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href={`/app/tables/qr-zip?branchId=${active.id}`}>
                    <Download aria-hidden="true" />
                    Download all
                  </a>
                </Button>
              </>
            ) : null}
            {canManage ? <AddTablesDialog action={addTablesAction} branchId={active.id} areas={areaChoices} /> : null}
          </>
        }
      />

      {tables.length === 0 ? (
        <Card>
          <EmptyState
            icon={Table2}
            title="No tables yet"
            body="Add your tables and we will make a QR code for each. Guests scan the code to see the menu and order."
          />
        </Card>
      ) : (
        groups.map((g) => (
          <section key={g.id} className="flex flex-col gap-3" aria-label={g.name || "Tables"}>
            {g.name ? (
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">{g.name}</h2>
                {canManage && g.id !== "none" ? (
                  <ActionForm action={deleteAreaAction} submit="Remove area" pending="Removing" submitVariant="outline" className="items-end">
                    <input type="hidden" name="areaId" value={g.id} />
                  </ActionForm>
                ) : null}
              </div>
            ) : null}
            {g.tables.length === 0 ? (
              <p className="text-text-muted">No tables in this area yet.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {g.tables.map((t) => (
                  <TableTile
                    key={t.id}
                    table={{ id: t.id, label: t.label, seats: t.seats, areaId: t.areaId, status: t.status, hasLiveQr: t.hasLiveQr }}
                    areas={areaChoices}
                    editAction={updateTableAction}
                    rotateAction={rotateQrAction}
                    revokeAction={revokeQrAction}
                  />
                ))}
              </ul>
            )}
          </section>
        ))
      )}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Areas</CardTitle>
            <CardDescription>Group tables by where they are, such as Indoor, Rooftop or Garden. Areas are optional.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={createAreaAction} submit="Add area" pending="Adding">
              <input type="hidden" name="branchId" value={active.id} />
              <TextField name="name" label="New area" placeholder="Indoor" required className="max-w-sm" />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
