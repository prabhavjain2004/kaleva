import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import { EmptyState } from "@/components/shared/state-panels";
import { HoursEditor } from "@/components/staff/hours-editor";
import { OpenNowCard } from "@/components/staff/open-now-card";
import { SpecialHoursCard } from "@/components/staff/special-hours-card";
import { INDIAN_STATE_OPTIONS, matchIndianState } from "@/lib/indian-states";
import { localDate } from "@/lib/time";
import { requireTenantContext } from "@/modules/access";
import { canChangeHours, getOutletSettings } from "@/modules/outlets";
import { resolveActiveOutlet } from "../../../active-outlet";
import {
  addOutletAction,
  removeSpecialHoursAction,
  saveHoursAction,
  saveOutletDetailsAction,
  saveSpecialHoursAction,
  setOpenNowAction,
} from "../actions";

export const metadata: Metadata = { title: "Outlet settings" };
export const dynamic = "force-dynamic";

function timezoneOptions(current: string) {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const list = all.includes(current) ? all : [current, ...all];
  if (!list.includes("Asia/Kolkata")) list.unshift("Asia/Kolkata");
  return list.map((z) => ({ value: z, label: z.replace(/_/g, " ") }));
}

export default async function OutletSettingsPage() {
  const ctx = await requireTenantContext();
  const { outlets, active } = await resolveActiveOutlet(ctx);
  if (!active) return <EmptyState title="No outlet to show" body="Your access does not include any outlet. Ask an Admin to update it." />;
  const view = await getOutletSettings(ctx, active.id);
  const multi = outlets.length > 1;
  const canEdit = ctx.kind === "admin" || ctx.assignments.some((a) => a.permissions.has("settings.manage"));
  const d = view.details;
  const canHours = canChangeHours(ctx, d.id);
  return (
    <>
      {canHours ? (
        <OpenNowCard branchId={d.id} outletName={multi ? d.name : undefined} state={view.openNow} action={setOpenNowAction} />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{multi ? `Outlet: ${d.name}` : "Your outlet"}</CardTitle>
          <CardDescription>{multi ? "Use the outlet switcher to look at another outlet." : "Where your guests are served. Guests see the address and opening times."}</CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <ActionForm action={saveOutletDetailsAction}>
              <input type="hidden" name="branchId" value={d.id} />
              <TextField name="name" label="Outlet name" defaultValue={d.name} required />
              <TextField name="addressLine1" label="Address" defaultValue={d.addressLine1} autoComplete="address-line1" />
              <TextField name="addressLine2" label="Address, second line" defaultValue={d.addressLine2} autoComplete="address-line2" />
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField name="city" label="City" defaultValue={d.city} autoComplete="address-level2" />
                <SelectField name="state" label="State" defaultValue={matchIndianState(d.state) ?? ""} options={INDIAN_STATE_OPTIONS} autoComplete="address-level1" />
                <TextField name="postalCode" label="PIN code" defaultValue={d.postalCode} autoComplete="postal-code" inputMode="numeric" />
              </div>
              <SelectField name="timezone" label="Time zone" defaultValue={d.timezone} options={timezoneOptions(d.timezone)} hint="Opening times and each business day follow this time zone." />
              <TextField
                name="businessDayCutoff"
                label="New business day starts at"
                type="time"
                defaultValue={d.businessDayCutoff}
                hint="Orders taken after midnight count for the day they started. 4:00 am suits most restaurants."
              />
            </ActionForm>
          ) : (
            <p className="text-sm text-text-muted">Only Admins can change this.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Opening hours</CardTitle>
          <CardDescription>With no hours set, guests can order at any time. Add a second time for a split shift.</CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <ActionForm action={saveHoursAction} submit="Save opening hours">
              <HoursEditor key={d.id} branchId={d.id} initial={view.hours} />
            </ActionForm>
          ) : (
            <p className="text-sm text-text-muted">Only Admins can change this.</p>
          )}
        </CardContent>
      </Card>

      <SpecialHoursCard
        branchId={d.id}
        today={localDate(new Date(), d.timezone)}
        days={view.special}
        canEdit={canHours}
        saveAction={saveSpecialHoursAction}
        removeAction={removeSpecialHoursAction}
      />

      {ctx.kind === "admin" ? (
        <Card>
          <CardHeader>
            <CardTitle>Add another outlet</CardTitle>
            <CardDescription>
              {multi ? "Your outlets: " : "Opening a second place? "}
              {outlets.map((o) => o.name).join(", ")}. The new outlet starts with the same settings, hours and kitchen counters.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addOutletAction} submit="Add outlet" pending="Adding">
              <TextField name="name" label="Name of the new outlet" required />
              <SelectField name="copyFromBranchId" label="Copy settings from" defaultValue={d.id} options={outlets.map((o) => ({ value: o.id, label: o.name }))} />
            </ActionForm>
            {outlets.length > 1 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {outlets.map((o) => (
                  <Badge key={o.id} tone={o.id === d.id ? "primary" : "neutral"}>
                    {o.name}
                  </Badge>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
