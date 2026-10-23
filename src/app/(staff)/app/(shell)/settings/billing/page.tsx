import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert } from "@/components/ui/alert";
import { ActionForm, SwitchField, TextField } from "@/components/shared/action-form";
import { EmptyState } from "@/components/shared/state-panels";
import { TaxAnswers } from "@/components/staff/setup-steps";
import { TaxModeForm } from "@/components/staff/tax-mode-form";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { getOutletSettings } from "@/modules/outlets";
import { getServiceCharge, getTaxDetails, listTaxRates } from "@/modules/taxes";
import { resolveActiveOutlet } from "../../../active-outlet";
import { addTaxRateAction, saveServiceChargeAction, saveTaxDetailsAction, saveTaxModeAction } from "../actions";

export const metadata: Metadata = { title: "Billing and tax" };
export const dynamic = "force-dynamic";

const percent = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 2)}%`;

export default async function BillingSettingsPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <EmptyState title="No outlet to show" body="Your access does not include any outlet. Ask an Admin to update it." />;
  const canEdit = canAdminOnly(ctx, "settings.tax");
  const [details, rates, service, outlet] = await Promise.all([getTaxDetails(ctx), listTaxRates(ctx), getServiceCharge(ctx, active.id), getOutletSettings(ctx, active.id)]);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>GST registration</CardTitle>
          <CardDescription>
            {details.gstRegistered
              ? "Shown on your bills. Change it here if your registration changes."
              : details.decided
                ? "You are not registered for GST, so your bills have no tax lines."
                : "Tell us whether you are registered for GST. This is needed before you can take orders."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!details.gstRegistered && details.decided ? (
            <Alert tone="info" title="Registered for GST now?">
              Choose Yes below. We will ask for your legal name and GSTIN, and how your menu prices work. Then give your menu items a tax rate.
            </Alert>
          ) : null}
          {canEdit ? (
            <ActionForm action={saveTaxDetailsAction} submit="Save GST details" key={active.id}>
              <input type="hidden" name="branchId" value={active.id} />
              <TaxAnswers
                registered={details.gstRegistered}
                legalName={details.legalName}
                gstin={details.gstin}
                includesTax={outlet.settings.pricesIncludeTax}
                askPrices={!details.gstRegistered}
              />
            </ActionForm>
          ) : (
            <p className="text-sm text-text-muted">Only Admins can change this.</p>
          )}
        </CardContent>
      </Card>

      {details.gstRegistered ? (
        <Card>
          <CardHeader>
            <CardTitle>Menu prices and tax{active.name ? `: ${active.name}` : ""}</CardTitle>
            <CardDescription>This is read when a bill is worked out. Your menu prices never change when you switch it.</CardDescription>
          </CardHeader>
          <CardContent>
            <TaxModeForm key={active.id} action={saveTaxModeAction} branchId={active.id} includesTax={outlet.settings.pricesIncludeTax} canEdit={canEdit} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Tax rates</CardTitle>
          <CardDescription>A new rate starts on its date. Earlier bills keep the rate they were made with.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {rates.history.length === 0 ? (
            <p className="text-text-muted">No tax rates yet. {details.gstRegistered ? "Add the rates you charge." : "You do not need any if you are not registered for GST."}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Rate</TableHead>
                  <TableHead>Applies from</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rates.history.map((r) => {
                  const inForce = rates.current.some((c) => c.name === r.name && c.validFrom === r.validFrom);
                  return (
                    <TableRow key={r.id}>
                      <TableCell>{r.name}</TableCell>
                      <TableCell>{percent(r.rateBp)}</TableCell>
                      <TableCell>{r.validFrom}</TableCell>
                      <TableCell>{inForce ? <Badge tone="success">In use</Badge> : <Badge>Not yet or replaced</Badge>}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {canEdit ? (
            <ActionForm action={addTaxRateAction} submit="Add rate" pending="Adding">
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField name="name" label="Name" placeholder="GST 5%" required />
                <TextField name="ratePercent" label="Rate (%)" type="number" inputMode="decimal" step="0.01" min={0} max={100} required />
                <TextField name="validFrom" label="Applies from" type="date" hint="Leave blank for today." />
              </div>
            </ActionForm>
          ) : null}
          <p className="text-sm text-text-muted">Standard slabs are suggestions until your accountant confirms them.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Service charge{active.name ? `: ${active.name}` : ""}</CardTitle>
          <CardDescription>Off by default. Whether tax applies to it is for your accountant to confirm.</CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <ActionForm action={saveServiceChargeAction} key={active.id}>
              <input type="hidden" name="branchId" value={active.id} />
              <SwitchField name="enabled" label="Add a service charge to bills" defaultChecked={service.enabled} />
              <TextField name="ratePercent" label="Service charge (%)" type="number" inputMode="decimal" step="0.01" min={0} max={30} defaultValue={service.rateBp / 100} className="max-w-48" />
              <SwitchField name="taxable" label="Tax applies to the service charge" defaultChecked={service.taxable} />
            </ActionForm>
          ) : (
            <p className="text-sm text-text-muted">
              {service.enabled ? `On at ${percent(service.rateBp)}.` : "Off."} Only Admins can change this.
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
