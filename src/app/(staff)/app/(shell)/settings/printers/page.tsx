import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, SwitchField, TextField } from "@/components/shared/action-form";
import { EmptyState } from "@/components/shared/state-panels";
import { formatInZone } from "@/lib/time";
import { can, requireTenantContext } from "@/modules/access";
import { listPrintJobs, listPrinters } from "@/modules/printing";
import { listStations } from "@/modules/stations";
import { resolveActiveOutlet } from "../../../active-outlet";
import { printTestPageAction, savePrinterAction } from "./actions";

export const metadata: Metadata = { title: "Printers" };
export const dynamic = "force-dynamic";

const KIND_OPTIONS = [
  { value: "browser", label: "This computer or tablet (the browser prints)" },
  { value: "bridge", label: "A thermal printer through the print bridge" },
];
const WIDTH_OPTIONS = [
  { value: "80", label: "80 mm paper" },
  { value: "58", label: "58 mm paper" },
];

/** Printers (UX_9.5.1): optional, explained in plain words, tested with a sample print. */
export default async function PrintersPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <EmptyState title="No outlet to show" body="Your access does not include any outlet. Ask an Admin to update it." />;
  const [printers, jobs, stationList] = await Promise.all([listPrinters(ctx, active.id), listPrintJobs(ctx, active.id), listStations(ctx, active.id)]);
  const canManage = can(ctx, "settings.manage", { branchId: active.id });
  const stationOptions = [{ value: "", label: "All counters" }, ...stationList.map((s) => ({ value: s.id, label: s.name }))];

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Printers at {active.name}</CardTitle>
          <CardDescription>
            Printing is optional. The kitchen screen works without any printer. A printer connected through the print bridge prints
            kitchen tickets by itself. Without one, press Print on a receipt and your browser prints it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {printers.length === 0 ? <p className="text-text-muted">No printers set up.</p> : null}
          {printers.map((p) => (
            <div key={p.id} className="flex flex-col gap-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.name}</span>
                <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "On" : "Off"}</Badge>
                <Badge>{p.kind === "bridge" ? "Print bridge" : "Browser"}</Badge>
              </div>
              {canManage ? (
                <>
                  <ActionForm action={savePrinterAction} submit="Save" pending="Saving">
                    <input type="hidden" name="branchId" value={active.id} />
                    <input type="hidden" name="printerId" value={p.id} />
                    <TextField name="name" label="Name" defaultValue={p.name} />
                    <SelectField name="kind" label="Connected through" options={KIND_OPTIONS} defaultValue={p.kind} />
                    <SelectField name="stationId" label="Prints tickets for" options={stationOptions} defaultValue={p.stationId ?? ""} />
                    <SelectField name="paperWidthMm" label="Paper" options={WIDTH_OPTIONS} defaultValue={String(p.paperWidthMm)} />
                    <SwitchField name="autoPrintTickets" label="Print kitchen tickets by itself" description="Only for a printer on the print bridge." defaultChecked={p.autoPrintTickets} />
                    <SwitchField name="active" label="In use" defaultChecked={p.active} />
                  </ActionForm>
                  <ActionForm action={printTestPageAction} submit="Print a test page" pending="Queueing" submitVariant="outline">
                    <input type="hidden" name="branchId" value={active.id} />
                    <input type="hidden" name="printerId" value={p.id} />
                  </ActionForm>
                </>
              ) : null}
            </div>
          ))}
          {canManage ? (
            <ActionForm action={savePrinterAction} submit="Add printer" pending="Adding">
              <input type="hidden" name="branchId" value={active.id} />
              <TextField name="name" label="New printer" placeholder="Kitchen printer" required />
              <SelectField name="kind" label="Connected through" options={KIND_OPTIONS} />
              <SelectField name="stationId" label="Prints tickets for" options={stationOptions} />
              <SelectField name="paperWidthMm" label="Paper" options={WIDTH_OPTIONS} />
              <SwitchField name="autoPrintTickets" label="Print kitchen tickets by itself" description="Only for a printer on the print bridge." />
            </ActionForm>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent prints</CardTitle>
          <CardDescription>
            To use a thermal printer, install the print bridge on a computer next to it and give it a printer key from{" "}
            <Link href="/app/settings/integrations" className="text-primary underline underline-offset-4">
              Integrations
            </Link>
            . If a print fails, the reason shows here and the order is not affected.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="text-text-muted">Nothing has been queued yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {jobs.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {j.title} <span className="text-text-muted">· {formatInZone(j.createdAt, active.timezone)}</span>
                    {j.lastError ? <span className="text-danger"> · {j.lastError}</span> : null}
                  </span>
                  <span className="flex items-center gap-3">
                    <Badge tone={j.status === "printed" ? "success" : j.status === "failed" ? "danger" : "warning"}>
                      {j.status === "printed" ? "Printed" : j.status === "failed" ? "Failed" : "Waiting"}
                    </Badge>
                    <Link href={`/app/print/${j.id}`} className="text-primary underline underline-offset-4">
                      Open to print
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
