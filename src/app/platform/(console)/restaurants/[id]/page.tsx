import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, SwitchField, TextAreaField, TextField } from "@/components/shared/action-form";
import { PageHeader } from "@/components/shared/page";
import { ActivityList } from "@/components/platform/activity-list";
import { OpenAccessDialog } from "@/components/platform/open-access-dialog";
import { SuspendTenantDialog, ReactivateTenantDialog } from "@/components/platform/suspend-dialog";
import { isUuid } from "@/lib/id";
import { formatPaise } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { MAX_TRIAL_EXTENSION_DAYS, getOrganizationBilling, listCatalog } from "@/modules/subscriptions";
import { ACCESS_STATE_LABELS, ACCESS_STATE_TONES } from "@/modules/subscriptions/client";
import { getRestaurantProfile, subscriptionWord } from "@/modules/platform";
import {
  extendTrialAction,
  grantDaysAction,
  openAccessAction,
  reactivateTenantAction,
  recordOfflinePaymentAction,
  refundPaymentAction,
  suspendTenantAction,
} from "../../../actions";

export const metadata: Metadata = {
  title: "Restaurant | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const date = (d: Date | null) => (d ? formatInZone(d, undefined, { dateStyle: "medium" }) : "None");
const dateTime = (d: Date | null) =>
  d ? formatInZone(d, undefined, { dateStyle: "medium", timeStyle: "short" }) : "None";
const REASON_HINT = "Recorded in the activity log (at least 10 characters).";

export default async function PlatformRestaurantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const profile = await getRestaurantProfile(id);
  if (!profile) notFound();
  const [billing, catalog] = await Promise.all([getOrganizationBilling(id), listCatalog()]);
  const sub = profile.subscription;
  const statusTone =
    profile.status === "active" ? "success" : profile.status === "suspended" ? "danger" : "warning";
  const trialing = billing.outlets.some((o) => o.core?.state === "trial");
  const productChoices = catalog.filter((p) => p.active).map((p) => ({ value: p.slug, label: p.name }));
  const outletChoices = billing.outlets.map((o) => ({ value: o.branchId, label: o.branchName }));

  return (
    <div className="flex flex-col gap-6">
      <Button asChild variant="ghost" size="sm" className="w-fit">
        <Link href="/platform/restaurants">
          <ChevronLeft aria-hidden="true" />
          All restaurants
        </Link>
      </Button>

      <PageHeader
        title={profile.name}
        description={`Joined ${date(profile.createdAt)}${profile.venueType ? ` · ${profile.venueType.replace(/_/g, " ")}` : ""}`}
        actions={
          <>
            <Badge tone={statusTone}>
              {profile.status === "active"
                ? "Active"
                : profile.status === "suspended"
                  ? "Suspended"
                  : "Pending deletion"}
            </Badge>
            {profile.status === "active" ? (
              <SuspendTenantDialog
                action={suspendTenantAction}
                organizationId={profile.id}
                restaurantName={profile.name}
              />
            ) : profile.status === "suspended" ? (
              <ReactivateTenantDialog
                action={reactivateTenantAction}
                organizationId={profile.id}
                restaurantName={profile.name}
              />
            ) : null}
            <OpenAccessDialog
              action={openAccessAction}
              organizationId={profile.id}
              name={profile.name}
            />
          </>
        }
      />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Outlets and what they have paid for</CardTitle>
            {sub ? <Badge tone="neutral">{subscriptionWord(sub.status)}</Badge> : null}
          </div>
          <CardDescription>
            Each outlet has its own dates. Orders, team members and tables are never limited, so there is nothing to
            meter.
            {profile.usage.monthlyOrders > 0 ? ` ${profile.usage.monthlyOrders} orders this month.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {billing.outlets.length === 0 ? <p className="text-sm text-text-muted">No outlets yet.</p> : null}
          {billing.outlets.map((o) => (
            <div key={o.branchId} className="rounded-(--card-radius) border border-border p-4">
              <p className="mb-2 text-sm font-semibold">{o.branchName}</p>
              <ul className="flex flex-col divide-y divide-border text-sm">
                {[o.core, ...o.addons]
                  .filter((x): x is NonNullable<typeof x> => x !== null)
                  .map((a) => (
                    <li key={a.slug} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        {a.name}
                        {a.overridden ? <span className="ml-2 text-text-muted">(set by an override)</span> : null}
                        {a.cancelled ? <span className="ml-2 text-text-muted">(will not renew)</span> : null}
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={ACCESS_STATE_TONES[a.state] ?? "neutral"}>
                          {ACCESS_STATE_LABELS[a.state] ?? a.state}
                        </Badge>
                        <span className="text-text-muted">
                          {a.state === "grace"
                            ? `deadline ${dateTime(a.graceEndsAt)}`
                            : a.endsAt
                              ? `${a.state === "expired" ? "ended" : "until"} ${dateTime(a.endsAt)}`
                              : "never held"}
                        </span>
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          {billing.mandate ? (
            <p className="text-sm text-text-muted">
              UPI AutoPay: {billing.mandate.status}, up to {formatPaise(billing.mandate.maxAmountPaise)} per
              collection.
              {billing.mandate.lastFailureReason ? ` Last failure: ${billing.mandate.lastFailureReason}` : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {billing.outlets.length > 0 ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Record an offline payment</CardTitle>
              <CardDescription>
                For a bank transfer or UPI paid to Kaleva outside the app. It gives the time paid for and an invoice.
                A reference can only be recorded once.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={recordOfflinePaymentAction} submit="Record payment" pending="Recording">
                <input type="hidden" name="organizationId" value={profile.id} />
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-sm font-medium">What it pays for</legend>
                  {billing.outlets.flatMap((o) =>
                    [o.core, ...o.addons]
                      .filter((x): x is NonNullable<typeof x> => x !== null)
                      .map((a) => (
                        <label key={`${o.branchId}|${a.slug}`} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="line" value={`${o.branchId}|${a.slug}`} />
                          {o.branchName}: {a.name}
                        </label>
                      )),
                  )}
                </fieldset>
                <TextField name="days" label="Days it covers" type="number" inputMode="numeric" min={1} defaultValue={30} />
                <TextField name="amount" label="Amount received (rupees, tax included)" inputMode="decimal" />
                <TextField name="reference" label="Bank or UPI reference" />
                <TextAreaField name="reason" label="Note" hint={REASON_HINT} rows={2} />
              </ActionForm>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Give free days</CardTitle>
                <CardDescription>
                  Adds days to a product at one outlet or all of them, from the later of now and when it ends.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={grantDaysAction} submit="Add days" pending="Adding">
                  <input type="hidden" name="organizationId" value={profile.id} />
                  <SelectField
                    name="branchId"
                    label="Outlet"
                    options={[{ value: "", label: "Every outlet" }, ...outletChoices]}
                  />
                  <SelectField name="productSlug" label="Product" options={productChoices} />
                  <TextField name="days" label="Days" type="number" inputMode="numeric" min={1} max={365} defaultValue={30} />
                  <TextAreaField name="reason" label="Reason" hint={REASON_HINT} rows={2} />
                </ActionForm>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Extend trial</CardTitle>
                <CardDescription>
                  {trialing
                    ? "Adds days to every outlet and product that is still on trial."
                    : "Only a restaurant that is still on trial can have its trial extended."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {trialing ? (
                  <ActionForm action={extendTrialAction} submit="Extend trial" pending="Extending">
                    <input type="hidden" name="organizationId" value={profile.id} />
                    <TextField
                      name="days"
                      label="Extra days"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_TRIAL_EXTENSION_DAYS}
                      defaultValue={7}
                      hint={`Up to ${MAX_TRIAL_EXTENSION_DAYS}.`}
                    />
                    <TextAreaField name="reason" label="Reason" hint={REASON_HINT} rows={2} />
                  </ActionForm>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Payments</CardTitle>
          <CardDescription>
            Subscription payments, newest first. A refund can also take back the days it paid for.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {billing.payments.length === 0 ? <p className="text-sm text-text-muted">No payments yet.</p> : null}
          {billing.payments.map((p) => (
            <div key={p.id} className="rounded-(--card-radius) border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular">{formatPaise(p.totalPaise)}</span>
                  <Badge tone={p.status === "succeeded" ? "success" : p.status === "failed" ? "danger" : "neutral"}>
                    {p.status.replace(/_/g, " ")}
                  </Badge>
                  <span className="text-text-muted">{p.method}</span>
                  {p.promoCode ? <span className="text-text-muted">code {p.promoCode}</span> : null}
                </span>
                <span className="text-text-muted">{dateTime(p.paidAt ?? p.createdAt)}</span>
              </div>
              {p.note ? <p className="mt-1 text-text-muted">{p.note}</p> : null}
              {p.refundedPaise > 0 ? (
                <p className="mt-1 text-text-muted">Refunded {formatPaise(p.refundedPaise)}</p>
              ) : null}
              {p.status === "succeeded" || p.status === "partially_refunded" ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-primary">Record a refund</summary>
                  <ActionForm action={refundPaymentAction} submit="Record refund" pending="Recording" className="mt-3">
                    <input type="hidden" name="organizationId" value={profile.id} />
                    <input type="hidden" name="paymentId" value={p.id} />
                    <TextField name="amount" label="Amount refunded (rupees)" inputMode="decimal" />
                    <SwitchField
                      name="revokeAccess"
                      label="Also take back the days it paid for"
                      description="Never goes below now."
                    />
                    <TextAreaField name="reason" label="Reason" hint={REASON_HINT} rows={2} />
                  </ActionForm>
                </details>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Plan history</CardTitle>
          <CardDescription>Trials, activations, renewals and changes to what this restaurant holds.</CardDescription>
        </CardHeader>
        <CardContent>
          {billing.events.length === 0 ? (
            <p className="text-sm text-text-muted">Nothing yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border text-sm">
              {billing.events.map((e, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{e.type.replace(/_/g, " ")}</span>
                    <span className="text-text-muted">
                      {" "}
                      · {e.productSlug}
                      {e.detail ? ` · ${e.detail}` : ""}
                    </span>
                  </span>
                  <span className="text-text-muted">{dateTime(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {profile.overrides.length > 0 || profile.flagOverrides.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Overrides</CardTitle>
            <CardDescription>Exceptions set for this restaurant on top of the global flags.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {profile.overrides.map((o) => (
              <Badge key={`e-${o.feature}`} tone="neutral">
                {o.feature}: {o.enabled ? (o.limit !== null ? `limit ${o.limit}` : "on") : "off"}
              </Badge>
            ))}
            {profile.flagOverrides.map((f) => (
              <Badge key={`f-${f.flag}`} tone="neutral">
                {f.flag}: {f.enabled ? "on" : "off"}
              </Badge>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Recent invoices</CardTitle>
          <CardDescription>What Kaleva has billed this restaurant.</CardDescription>
        </CardHeader>
        <CardContent>
          {profile.invoices.length === 0 ? (
            <p className="text-sm text-text-muted">No invoices yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {profile.invoices.map((inv) => (
                <li key={inv.number} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span>
                    <span className="font-mono">{inv.number}</span>
                    <span className="text-text-muted"> · {inv.description}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-mono tabular">{formatPaise(inv.amountPaise)}</span>
                    <Badge tone={inv.status === "paid" ? "success" : "warning"}>{inv.status}</Badge>
                    {inv.paidAt ? <span className="text-text-muted">{date(inv.paidAt)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Platform activity</CardTitle>
          <CardDescription>What the platform team did for this restaurant.</CardDescription>
        </CardHeader>
        <CardContent>
          <ActivityList rows={profile.activity} showRestaurant={false} />
        </CardContent>
      </Card>
    </div>
  );
}
