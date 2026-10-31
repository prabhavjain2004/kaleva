import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextAreaField, TextField } from "@/components/shared/action-form";
import { NoAccess } from "@/components/shared/page";
import { CheckoutBuilder } from "@/components/staff/checkout-builder";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { readOrganization } from "@/modules/tenancy";
import { getBillingOverview, type BillingOverview } from "@/modules/subscriptions";
import { ACCESS_STATE_LABELS, ACCESS_STATE_TONES, durationLabel } from "@/modules/subscriptions/client";
import { formatInZone } from "@/lib/time";
import { formatPaise } from "@/lib/money";
import { cancelDeletionAction, requestDeletionAction, exportDataAction } from "../actions";
import { cancelAutopayAction, setAddonRenewalAction, startAutopayAction } from "./actions";

export const metadata: Metadata = { title: "Plan and subscription" };
export const dynamic = "force-dynamic";

const dateTime = (d: Date | null) =>
  d ? formatInZone(d, undefined, { dateStyle: "medium", timeStyle: "short" }) : "";

type Outlet = BillingOverview["outlets"][number];
type Product = NonNullable<Outlet["core"]>;

function statusLine(a: Product): string {
  if (a.state === "trial") return `Free trial until ${dateTime(a.endsAt)}`;
  if (a.state === "active") return `Paid until ${dateTime(a.endsAt)}`;
  if (a.state === "grace") return `Payment due by ${dateTime(a.graceEndsAt)}`;
  return a.endsAt ? `Ended ${dateTime(a.endsAt)}` : "Not switched on";
}

const PAYMENT_STATUS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  created: { label: "Started", tone: "neutral" },
  pending: { label: "Waiting for confirmation", tone: "warning" },
  succeeded: { label: "Paid", tone: "success" },
  failed: { label: "Did not go through", tone: "danger" },
  refunded: { label: "Refunded", tone: "neutral" },
  partially_refunded: { label: "Partly refunded", tone: "neutral" },
};

/**
 * Plan and subscription (UX_8.2). What each outlet has paid for and until when, how to pay or renew, UPI AutoPay, the payment
 * history, and data export and deletion. Prices and rules come from the catalogue and billing settings a Super Admin edits.
 */
export default async function SubscriptionSettingsPage() {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Plan and subscription" />;
  const org = await readOrganization(ctx);
  const canManage = canAdminOnly(ctx, "subscription.manage");
  const overview = await getBillingOverview(ctx);
  const core = overview.products.find((p) => p.kind === "core");
  const addons = overview.products.filter((p) => p.kind === "addon" && p.sellable);
  const restricted = overview.outlets.some((o) => o.mode === "restricted");

  return (
    <div className="flex flex-col gap-6">
      {overview.paymentDeadline ? (
        <div role="alert" className="flex items-start gap-3 rounded-(--card-radius) border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Your subscription has expired.</strong> Please pay by {dateTime(overview.paymentDeadline)} to avoid
            interruption to your restaurant. Until then orders and the kitchen carry on. Inventory is paused until you pay.
          </p>
        </div>
      ) : restricted ? (
        <div role="alert" className="flex items-start gap-3 rounded-(--card-radius) border border-danger/40 bg-danger/5 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>New orders are paused.</strong> The payment time has ended for at least one outlet. Open tables can still
            be billed and closed. Your records are safe and you can still see and export them. Pay below to start again.
          </p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Your outlets</CardTitle>
          <CardDescription>
            {core ? `${core.name} is charged per outlet.` : ""} There is no charge per team member, order or table, and no limit on any of them.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {overview.outlets.map((o) => (
            <div key={o.branchId} className="rounded-(--card-radius) border border-border p-4">
              <p className="pb-2 text-sm font-semibold">{o.branchName}</p>
              <ul className="flex flex-col divide-y divide-border text-sm">
                {[o.core, ...o.addons]
                  .filter((a): a is Product => a !== null)
                  .map((a) => (
                    <li key={a.slug} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <span className="flex flex-col">
                        <span className="font-medium">{a.name}</span>
                        <span className="text-text-muted">
                          {statusLine(a)}
                          {a.cancelled && a.state !== "expired" ? ". Will not renew." : ""}
                          {a.kind === "addon" && o.mode === "grace" ? ". Paused until you pay." : ""}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-3">
                        <Badge tone={ACCESS_STATE_TONES[a.state] ?? "neutral"}>{ACCESS_STATE_LABELS[a.state] ?? a.state}</Badge>
                        {canManage && a.kind === "addon" && a.state !== "expired" ? (
                          <ActionForm
                            action={setAddonRenewalAction}
                            submit={a.cancelled ? "Renew again" : "Stop renewing"}
                            pending="Saving"
                            submitVariant="outline"
                          >
                            <input type="hidden" name="branchId" value={o.branchId} />
                            <input type="hidden" name="productSlug" value={a.slug} />
                            <input type="hidden" name="renew" value={a.cancelled ? "true" : "false"} />
                          </ActionForm>
                        ) : null}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>

      {core ? (
        <Card>
          <CardHeader>
            <CardTitle>Pay or renew</CardTitle>
            <CardDescription>
              {core.name} is {core.prices[0] ? `${formatPaise(core.prices.find((p) => p.durationDays === 30)?.pricePaise ?? core.prices[0].pricePaise)} per outlet for ${durationLabel(core.prices.find((p) => p.durationDays === 30)?.durationDays ?? core.prices[0].durationDays)}` : "not priced yet"}.
              {addons.length > 0 ? ` Add ${addons.map((a) => a.name).join(" or ")} for the outlets that need it.` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CheckoutBuilder
              coreSlug={core.slug}
              coreName={core.name}
              outlets={overview.outlets.map((o) => ({
                branchId: o.branchId,
                name: o.branchName,
                status: o.core ? statusLine(o.core) : "Not switched on",
                needsPayment: !o.core || o.core.state !== "active",
              }))}
              addons={addons.map((a) => ({ slug: a.slug, name: a.name }))}
              durations={core.prices}
              canPay={canManage}
              providerReady={overview.providerReady}
              keySeed={randomUUID().replace(/-/g, "")}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>UPI AutoPay</CardTitle>
          <CardDescription>
            Renew automatically when your time ends. You approve it in your UPI app, and you can cancel it any time. The time you
            have already paid for is never shortened.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {overview.mandate ? (
            <>
              <p className="flex flex-wrap items-center gap-2">
                <Badge tone={overview.mandate.status === "active" ? "success" : "warning"}>
                  {overview.mandate.status === "active" ? "On" : overview.mandate.status === "pending" ? "Waiting for your approval" : overview.mandate.status}
                </Badge>
                <span className="text-text-muted">Collects up to {formatPaise(overview.mandate.maxAmountPaise)} each time.</span>
              </p>
              {overview.mandate.lastFailureAt ? (
                <p className="text-danger">
                  The last collection failed{overview.mandate.lastFailureReason ? `: ${overview.mandate.lastFailureReason}` : ""}. You can
                  pay above by hand.
                </p>
              ) : null}
              {canManage ? (
                <ActionForm action={cancelAutopayAction} submit="Cancel UPI AutoPay" pending="Cancelling" submitVariant="outline" />
              ) : null}
            </>
          ) : (
            <>
              <p className="text-text-muted">UPI AutoPay is off. You are paying by hand, whenever you choose.</p>
              {canManage ? (
                <ActionForm action={startAutopayAction} submit="Set up UPI AutoPay" pending="Starting" submitVariant="outline" />
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payment history</CardTitle>
        </CardHeader>
        <CardContent>
          {overview.payments.length === 0 ? (
            <p className="text-sm text-text-muted">No payments yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {overview.payments.map((p) => {
                const st = PAYMENT_STATUS[p.status] ?? { label: p.status, tone: "neutral" as const };
                return (
                  <li key={p.id} className="flex flex-col gap-1 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular">{formatPaise(p.totalPaise)}</span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {p.promoCode ? <span className="text-text-muted">code {p.promoCode} took off {formatPaise(p.discountPaise)}</span> : null}
                      </span>
                      <span className="text-text-muted">{dateTime(p.paidAt ?? p.createdAt)}</span>
                    </div>
                    <p className="text-text-muted">
                      {p.lines.map((l) => `${l.branchName}: ${l.productName}, ${durationLabel(l.days)}`).join(" · ")}
                    </p>
                    {p.failureReason ? <p className="text-danger">{p.failureReason}</p> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {org?.status === "pending_deletion" ? (
        <div className="flex items-center gap-2 rounded-md bg-warning/10 p-3 text-sm text-text">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>Scheduled for deletion (30-day grace period).</span>
          <ActionForm action={cancelDeletionAction} submit="Cancel deletion" />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Export restaurant data</CardTitle>
          <CardDescription>
            Download a backup of your restaurant profile, outlets, menu, orders and bills. You can always do this, even when your
            subscription has ended.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={exportDataAction} submit="Download JSON export" />
        </CardContent>
      </Card>

      {canManage && org?.status !== "pending_deletion" ? (
        <Card className="border-danger/30">
          <CardHeader>
            <div className="flex items-center gap-2 text-danger">
              <ShieldAlert className="size-5" aria-hidden="true" />
              <CardTitle>Delete this restaurant</CardTitle>
            </div>
            <CardDescription>
              Starts a 30-day grace period. You can cancel deletion any time during it. Financial records are kept for legal
              compliance. Nothing is ever deleted just because a subscription ended.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={requestDeletionAction} submit="Request deletion" submitVariant="danger">
              <TextAreaField name="reason" label="Reason for deletion" hint="At least 10 characters." required />
              <TextField name="confirmedName" label={`Type "${org?.name}" to confirm`} required autoComplete="off" />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

