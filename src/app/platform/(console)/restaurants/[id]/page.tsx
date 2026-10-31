import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, TextAreaField, TextField } from "@/components/shared/action-form";
import { PageHeader } from "@/components/shared/page";
import { ActivityList } from "@/components/platform/activity-list";
import { OpenAccessDialog } from "@/components/platform/open-access-dialog";
import { SuspendTenantDialog, ReactivateTenantDialog } from "@/components/platform/suspend-dialog";
import { withPlatformRole } from "@/lib/db/scope";
import { isUuid } from "@/lib/id";
import { formatPaise } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { ensureDefaultPlans, plans } from "@/modules/subscriptions";
import {
  MAX_TRIAL_EXTENSION_DAYS,
  getRestaurantProfile,
  subscriptionWord,
} from "@/modules/platform";
import {
  changePlanAction,
  extendTrialAction,
  openAccessAction,
  reactivateTenantAction,
  suspendTenantAction,
} from "../../../actions";

export const metadata: Metadata = {
  title: "Restaurant | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const date = (d: Date | null) => (d ? formatInZone(d, undefined, { dateStyle: "medium" }) : "None");

/** A usage figure against its limit, with a bar and the numbers in words, so the bar is never the only signal. */
function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const over = limit !== null && used > limit;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="font-mono tabular">
          {used}
          {limit !== null ? <span className="text-text-muted"> of {limit}</span> : null}
        </span>
      </div>
      <div className="h-2 rounded-full bg-surface-sunken" aria-hidden="true">
        <div
          className={over ? "h-2 rounded-full bg-state-late" : "h-2 rounded-full bg-primary"}
          style={{ width: `${pct}%` }}
        />
      </div>
      {over ? <p className="text-xs text-state-late">Over the plan limit</p> : null}
    </div>
  );
}

export default async function PlatformRestaurantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const profile = await getRestaurantProfile(id);
  if (!profile) notFound();
  const offered = await withPlatformRole({}, async (tx) => {
    // A fresh install has no plans until something asks for them.
    await ensureDefaultPlans(tx);
    return tx
      .select({ slug: plans.slug, name: plans.name })
      .from(plans)
      .where(eq(plans.active, true));
  });
  const sub = profile.subscription;
  const statusTone =
    profile.status === "active" ? "success" : profile.status === "suspended" ? "danger" : "warning";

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

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Subscription</CardTitle>
            <CardDescription>
              Payment and plan state. Never includes what the restaurant sells.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sub ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-text-muted">Plan</dt>
                <dd className="font-medium">
                  {sub.planName} · {sub.billingCycle}
                </dd>
                <dt className="text-text-muted">State</dt>
                <dd>
                  <Badge
                    tone={
                      ["past_due", "grace", "suspended", "expired"].includes(sub.status)
                        ? "warning"
                        : "neutral"
                    }
                  >
                    {subscriptionWord(sub.status)}
                  </Badge>
                  {sub.suspendedBy ? (
                    <span className="ml-2 text-text-muted">
                      suspended by{" "}
                      {sub.suspendedBy === "platform" ? "the platform team" : "billing"}
                    </span>
                  ) : null}
                </dd>
                {sub.status === "trial" ? (
                  <>
                    <dt className="text-text-muted">Trial ends</dt>
                    <dd>{date(sub.trialEndsAt)}</dd>
                  </>
                ) : (
                  <>
                    <dt className="text-text-muted">Current period ends</dt>
                    <dd>{date(sub.currentPeriodEnd)}</dd>
                  </>
                )}
                {sub.cancelAtPeriodEnd ? (
                  <>
                    <dt className="text-text-muted">Cancellation</dt>
                    <dd>Cancels at the end of this period</dd>
                  </>
                ) : null}
              </dl>
            ) : (
              <p className="text-sm text-text-muted">
                This restaurant has not started its subscription yet. It starts when the owner first
                opens Billing, and the plan and trial tools appear then.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>This month against the plan.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Meter
              label="Orders this month"
              used={profile.usage.monthlyOrders}
              limit={profile.limits?.maxMonthlyOrders ?? null}
            />
            <Meter
              label="Outlets"
              used={profile.usage.outlets}
              limit={profile.limits?.maxOutlets ?? null}
            />
            <Meter
              label="Team members"
              used={profile.usage.staff}
              limit={profile.limits?.maxStaff ?? null}
            />
          </CardContent>
        </Card>
      </div>

      {sub ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Change plan</CardTitle>
              <CardDescription>
                Moves the restaurant to another plan or billing cycle. Dates and payment state stay
                as they are.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={changePlanAction} submit="Change plan" pending="Changing">
                <input type="hidden" name="organizationId" value={profile.id} />
                <SelectField
                  name="planSlug"
                  label="Plan"
                  defaultValue={sub.planSlug}
                  options={offered.map((p) => ({ value: p.slug, label: p.name }))}
                />
                <SelectField
                  name="billingCycle"
                  label="Billing"
                  defaultValue={sub.billingCycle}
                  options={[
                    { value: "monthly", label: "Monthly" },
                    { value: "annual", label: "Annual" },
                  ]}
                />
                <TextAreaField
                  name="reason"
                  label="Reason"
                  hint="Recorded in the activity log (at least 10 characters)."
                  rows={2}
                  required
                />
              </ActionForm>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Extend trial</CardTitle>
              <CardDescription>
                {sub.status === "trial"
                  ? `Adds days to the trial that ends ${date(sub.trialEndsAt)}.`
                  : "Only a restaurant that is still on trial can have its trial extended."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {sub.status === "trial" ? (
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
                    required
                  />
                  <TextAreaField
                    name="reason"
                    label="Reason"
                    hint="Recorded in the activity log (at least 10 characters)."
                    rows={2}
                    required
                  />
                </ActionForm>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {profile.overrides.length > 0 || profile.flagOverrides.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Overrides</CardTitle>
            <CardDescription>
              Exceptions set for this restaurant on top of its plan and the global flags.
            </CardDescription>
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
                <li
                  key={inv.number}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <span>
                    <span className="font-mono">{inv.number}</span>
                    <span className="text-text-muted"> · {inv.description}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-mono tabular">{formatPaise(inv.amountPaise)}</span>
                    <Badge tone={inv.status === "paid" ? "success" : "warning"}>{inv.status}</Badge>
                    {inv.paidAt ? (
                      <span className="text-text-muted">{date(inv.paidAt)}</span>
                    ) : null}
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
