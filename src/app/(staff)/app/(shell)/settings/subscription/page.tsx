import type { Metadata } from "next";
import { Download, AlertTriangle, ShieldAlert, Sparkles, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField, TextAreaField } from "@/components/shared/action-form";
import { ChoiceCards } from "@/components/shared/choice-cards";
import { PageHeader } from "@/components/shared/page";
import { requireTenantContext, canAdminOnly } from "@/modules/access";
import { readOrganization } from "@/modules/tenancy";
import {
  getTenantSubscription,
  listPlans,
  getUsageMeters,
} from "@/modules/subscriptions";
import {
  SUBSCRIPTION_STATUS_LABELS,
  SUBSCRIPTION_STATUS_TONES,
} from "@/modules/subscriptions/client";
import { formatInZone } from "@/lib/time";
import { formatPaise } from "@/lib/money";
import {
  changePlanAction,
  requestDeletionAction,
  cancelDeletionAction,
  exportDataAction,
} from "../actions";

export const metadata: Metadata = { title: "Plan & Subscription" };
export const dynamic = "force-dynamic";

export default async function SubscriptionSettingsPage() {
  const ctx = await requireTenantContext();
  const org = await readOrganization(ctx);
  const canManage = canAdminOnly(ctx, "settings.tax"); // Admin-level access

  const [sub, plans, meters] = await Promise.all([
    getTenantSubscription(ctx),
    listPlans(ctx),
    getUsageMeters(ctx),
  ]);

  const renewalDate = sub.currentPeriodEnd
    ? formatInZone(sub.currentPeriodEnd, undefined, { dateStyle: "medium" })
    : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Current Subscription Card */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-xl font-bold">{sub.planName} Plan</CardTitle>
                <Badge tone={SUBSCRIPTION_STATUS_TONES[sub.status] ?? "neutral"}>
                  {SUBSCRIPTION_STATUS_LABELS[sub.status] ?? sub.status}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                {sub.status === "trial" && sub.trialEndsAt
                  ? `Free trial ends on ${formatInZone(sub.trialEndsAt, undefined, { dateStyle: "medium" })}.`
                  : renewalDate
                  ? `Renews on ${renewalDate} (${sub.billingCycle} billing).`
                  : null}
              </CardDescription>
            </div>
            {org?.status === "pending_deletion" ? (
              <div className="flex items-center gap-2 rounded-md bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span>Scheduled for deletion (30-day grace period).</span>
                <ActionForm action={cancelDeletionAction} submit="Cancel Deletion" />
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              Usage & Capacity Limits
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {meters.map((m) => (
                <div
                  key={m.metric}
                  className={`rounded-lg border p-4 ${
                    m.isLimitReached
                      ? "border-red-500/40 bg-red-500/5"
                      : m.isNearLimit
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-border bg-surface"
                  }`}
                >
                  <div className="flex justify-between items-center text-sm font-medium mb-1">
                    <span>{m.label}</span>
                    <span className="font-mono text-xs text-text-muted">
                      {m.current} of {m.max.toLocaleString()}
                    </span>
                  </div>
                  {/* Progress Bar */}
                  <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        m.isLimitReached ? "bg-red-500" : m.isNearLimit ? "bg-amber-500" : "bg-primary"
                      }`}
                      style={{ width: `${m.percentage}%` }}
                    />
                  </div>
                  {m.isLimitReached ? (
                    <p className="mt-2 text-xs text-red-600 dark:text-red-400">Limit reached</p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Plan Selection / Upgrade Prompt */}
      {canManage ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" aria-hidden="true" />
              <CardTitle>Change Plan</CardTitle>
            </div>
            <CardDescription>
              Select a higher tier to add more outlets, invite team members, or unlock advanced features.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={changePlanAction} submit="Update Subscription">
              <ChoiceCards
                name="planSlug"
                legend="Available Plans"
                columns={3}
                defaultValue={sub.planSlug}
                options={plans.map((p) => {
                  const mPrice = p.prices.find((pr) => pr.billingCycle === "monthly");
                  return {
                    value: p.slug,
                    label: p.name,
                    description: `${mPrice ? formatPaise(mPrice.pricePaise) + "/mo" : "Free"} — ${p.maxOutlets} outlet${p.maxOutlets === 1 ? "" : "s"}, ${p.maxStaff} staff`,
                  };
                })}
              />

              <ChoiceCards
                name="billingCycle"
                legend="Billing Frequency"
                columns={2}
                defaultValue={sub.billingCycle}
                options={[
                  { value: "monthly", label: "Monthly", description: "Billed every month" },
                  { value: "annual", label: "Annual", description: "Billed once a year (save up to 20%)" },
                ]}
              />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {/* Data Export (UX_8.6.1) */}
      <Card>
        <CardHeader>
          <CardTitle>Export Restaurant Data</CardTitle>
          <CardDescription>
            Download a full backup of your restaurant profile, outlets, catalogue, orders, and bills in JSON format.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={exportDataAction} submit="Download JSON Export" />
        </CardContent>
      </Card>

      {/* Danger Zone: Restaurant Deletion (UX_8.6.1) */}
      {canManage && org?.status !== "pending_deletion" ? (
        <Card className="border-red-500/30">
          <CardHeader>
            <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <ShieldAlert className="size-5" aria-hidden="true" />
              <CardTitle>Delete This Restaurant</CardTitle>
            </div>
            <CardDescription>
              Starts a 30-day grace period. You can cancel deletion anytime during the grace period. Financial records are retained for legal audit compliance.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={requestDeletionAction} submit="Request Deletion" submitVariant="danger">
              <TextAreaField
                name="reason"
                label="Reason for deletion"
                hint="Minimum 10 characters."
                required
              />
              <TextField
                name="confirmedName"
                label={`Type "${org?.name}" to confirm`}
                required
                autoComplete="off"
              />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
