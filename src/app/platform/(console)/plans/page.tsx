import type { Metadata } from "next";
import { CreditCard, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page";
import { withPlatformRole } from "@/lib/db/scope";
import { plans, planPrices } from "@/modules/subscriptions/schema";
import { ensureDefaultPlans } from "@/modules/subscriptions/service";
import { currentPlatformAdmin } from "@/modules/platform";
import { redirect } from "next/navigation";
import { formatPaise } from "@/lib/money";
import { eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Plans & Pricing | Platform", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PlatformPlansPage() {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");

  const planList = await withPlatformRole({}, async (tx) => {
    await ensureDefaultPlans(tx);
    const pRows = await tx.select().from(plans);
    const prRows = await tx.select().from(planPrices);
    return pRows.map((p) => ({
      ...p,
      prices: prRows.filter((pr) => pr.planId === p.id),
    }));
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Plans and Pricing"
        description="Configurable platform subscription tiers, capacity limits, and enabled modules."
      />

      <div className="grid gap-6 md:grid-cols-3">
        {planList.map((plan) => {
          const monthlyPrice = plan.prices.find((pr) => pr.billingCycle === "monthly");
          const annualPrice = plan.prices.find((pr) => pr.billingCycle === "annual");

          return (
            <Card key={plan.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-xl font-bold">{plan.name}</CardTitle>
                  <Badge tone={plan.active ? "success" : "neutral"}>
                    {plan.active ? "Active" : "Archived"}
                  </Badge>
                </div>
                <CardDescription className="min-h-10">{plan.description}</CardDescription>
                <div className="mt-4 pt-2 border-t border-border">
                  <div className="text-2xl font-bold font-mono">
                    {monthlyPrice ? formatPaise(monthlyPrice.pricePaise) : "Free"}
                    <span className="text-sm font-normal text-text-muted"> / month</span>
                  </div>
                  {annualPrice ? (
                    <div className="text-xs text-text-muted mt-0.5">
                      {formatPaise(annualPrice.pricePaise)} billed annually
                    </div>
                  ) : null}
                </div>
              </CardHeader>

              <CardContent className="flex flex-col gap-4">
                <div className="text-sm space-y-2">
                  <div className="flex justify-between py-1 border-b border-border/50">
                    <span className="text-text-muted">Outlets</span>
                    <span className="font-medium font-mono">{plan.maxOutlets}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/50">
                    <span className="text-text-muted">Team Members</span>
                    <span className="font-medium font-mono">{plan.maxStaff}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/50">
                    <span className="text-text-muted">Monthly Orders</span>
                    <span className="font-medium font-mono">{plan.maxMonthlyOrders.toLocaleString()}</span>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                    Included Modules
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {plan.features.map((feat) => (
                      <span
                        key={feat}
                        className="inline-flex items-center gap-1 rounded bg-surface-muted px-2 py-0.5 text-xs font-medium"
                      >
                        <CheckCircle2 className="size-3 text-primary" aria-hidden="true" />
                        {feat}
                      </span>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
