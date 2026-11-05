import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/shared/action-form";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { CheckoutBuilder } from "@/components/staff/checkout-builder";
import { AutopayCard } from "@/components/staff/autopay-card";
import { PaymentConfirming } from "@/components/staff/payment-confirming";
import { PlanNext, PlanStatus } from "@/components/staff/plan-status";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { getBillingOverview, summarisePlan, syncAutopay, type BillingOverview } from "@/modules/subscriptions";
import { ACCESS_STATE_LABELS, ACCESS_STATE_TONES, durationLabel } from "@/modules/subscriptions/client";
import { formatInZone } from "@/lib/time";
import { formatPaise } from "@/lib/money";
import { setAddonRenewalAction } from "../settings/subscription/actions";

export const metadata: Metadata = { title: "Your plan" };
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
 * Your plan (UX_8.2): one place for the free trial and the subscription. It leads with where the restaurant stands and what
 * happens next, then what each outlet has, then how to pay, then the payment history. Data export and deletion live under
 * Settings, Your data. Prices and rules come from the catalogue and billing settings a Super Admin edits.
 */
export default async function PlanPage({ searchParams }: { searchParams: Promise<{ confirming?: string }> }) {
  const { confirming } = await searchParams;
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Your plan" />;
  const canManage = canAdminOnly(ctx, "subscription.manage");
  // An approval whose message from the payment provider was lost is caught up here, before the page is read, so it never keeps asking
  // the owner to set autopay up again. It changes nothing when there is nothing waiting or the provider cannot be reached.
  if (canManage) await syncAutopay(ctx).catch(() => undefined);
  const overview = await getBillingOverview(ctx);
  const core = overview.products.find((p) => p.kind === "core");
  const addons = overview.products.filter((p) => p.kind === "addon" && p.sellable);
  const monthly = core?.prices.find((p) => p.durationDays === 30) ?? core?.prices[0];

  // The newest payment decides what the owner is told after coming back from the payment window.
  const latest = overview.payments[0];
  const waiting = confirming === "1" && (!latest || latest.status === "created" || latest.status === "pending");
  // After approving autopay, the owner waits for the provider's message that it is switched on.
  const autopayOn = overview.autopay !== null && overview.autopay.status !== "halted";
  const autopayWaiting = confirming === "autopay" && !autopayOn;
  // Autopay that will keep charging. While it does, the pay form does not offer to set it up again, and the add-ons it covers are
  // shown as covered, not as "will not renew" (a charge switches their renewal back on).
  const autopayLive = autopayOn && overview.autopay !== null && !overview.autopay.cancelRequested;
  const coveredByAutopay = new Set(autopayLive ? (overview.autopay?.lines ?? []).map((l) => `${l.branchId}|${l.productSlug}`) : []);

  const summary = summarisePlan({
    cores: overview.outlets.map((o) => o.core).filter((c): c is Product => c !== null),
    config: overview.config,
    now: new Date(),
    format: dateTime,
    autopay: autopayOn && overview.autopay && !overview.autopay.cancelRequested ? { nextChargeAt: overview.autopay.nextChargeAt } : null,
  });

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Your plan" description="Where you stand, what happens next, and how to pay." />

      {confirming === "autopay" ? (
        autopayWaiting ? (
          <PaymentConfirming />
        ) : (
          <Alert tone="success" title="Autopay is on">
            Thank you. You will be charged every 30 days, and you can stop it any time on this page.
          </Alert>
        )
      ) : null}

      {confirming === "1" ? (
        waiting ? (
          <PaymentConfirming />
        ) : latest?.status === "succeeded" ? (
          <Alert tone="success" title="Payment received">
            Thank you. Your plan has been updated.
          </Alert>
        ) : latest?.status === "failed" ? (
          <Alert tone="danger" title="The payment did not go through">
            {latest.failureReason ?? "Nothing was charged for it."} You can try again below.
          </Alert>
        ) : null
      ) : null}

      <PlanStatus summary={summary} canPay={canManage} />
      <PlanNext steps={summary.next} />

      {overview.autopay ? <AutopayCard autopay={overview.autopay} canManage={canManage} /> : null}

      <section aria-labelledby="outlets-h" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="outlets-h" className="text-xl font-semibold">
            What you have
          </h2>
          <p className="max-w-prose text-text-muted">
            {core && monthly
              ? `${core.name} is ${formatPaise(monthly.pricePaise, { trimZeroDecimals: true })} per outlet for ${durationLabel(monthly.durationDays)}. `
              : ""}
            There is no charge per team member, order or table, and no limit on any of them.
          </p>
        </div>
        <div className="flex flex-col gap-3">
          {overview.outlets.map((o) => (
            <Card key={o.branchId}>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg">{o.branchName}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col divide-y divide-border">
                  {[o.core, ...o.addons]
                    .filter((a): a is Product => a !== null)
                    .map((a) => (
                      <li key={a.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <span className="flex flex-col">
                          <span className="font-medium">{a.name}</span>
                          <span className="text-text-muted">
                            {statusLine(a)}
                            {a.kind === "addon" && coveredByAutopay.has(`${o.branchId}|${a.slug}`)
                              ? ". Covered by autopay."
                              : a.cancelled && a.state !== "expired"
                                ? ". Will not renew."
                                : ""}
                            {a.kind === "addon" && o.mode === "grace" ? ". Paused until you pay." : ""}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-3">
                          <Badge tone={ACCESS_STATE_TONES[a.state] ?? "neutral"}>{ACCESS_STATE_LABELS[a.state] ?? a.state}</Badge>
                          {canManage &&
                          a.kind === "addon" &&
                          a.state !== "expired" &&
                          !coveredByAutopay.has(`${o.branchId}|${a.slug}`) ? (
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
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {core ? (
        <section id="pay" aria-labelledby="pay-h" className="flex scroll-mt-6 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="pay-h" className="text-xl font-semibold">
              Pay or renew
            </h2>
            <p className="max-w-prose text-text-muted">
              {autopayLive
                ? "Pay once for extra days."
                : "Pay once for the days you choose, or pay automatically every 30 days and stop any time."}
              {addons.length > 0 ? ` Add ${addons.map((a) => a.name).join(" or ")} for the outlets that need it.` : ""}
            </p>
          </div>
          <Card>
            <CardContent className="p-5 sm:p-6">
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
                autopayAvailable={overview.autopayAvailable}
                autopayLive={autopayLive}
                keySeed={randomUUID().replace(/-/g, "")}
              />
            </CardContent>
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="history-h">
        <details className="group rounded-(--card-radius) border border-border bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5">
            <h2 id="history-h" className="text-xl font-semibold">
              Payment history
            </h2>
            <span className="text-text-muted">
              {overview.payments.length === 0 ? "No payments yet" : `${overview.payments.length} recent`}
            </span>
          </summary>
          <div className="border-t border-border px-5 pb-2">
            {overview.payments.length === 0 ? (
              <p className="py-4 text-text-muted">When you pay, each payment shows here with what it was for.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {overview.payments.map((p) => {
                  const st = PAYMENT_STATUS[p.status] ?? { label: p.status, tone: "neutral" as const };
                  return (
                    <li key={p.id} className="flex flex-col gap-1 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-mono tabular">{formatPaise(p.totalPaise)}</span>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {p.promoCode ? (
                            <span className="text-text-muted">
                              code {p.promoCode} took off {formatPaise(p.discountPaise)}
                            </span>
                          ) : null}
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
          </div>
        </details>
      </section>

      <p className="text-text-muted">
        Want a copy of your data, or to close your restaurant? See{" "}
        <Link href="/app/settings/data" className="underline underline-offset-4">
          Settings, Your data
        </Link>
        .
      </p>
    </div>
  );
}
