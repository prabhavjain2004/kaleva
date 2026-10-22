// Loading the menu module registers the "Menu" item of the setup checklist.
import "@/modules/menu";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page";
import { SetupChecklist } from "@/components/staff/setup-checklist";
import { can, reachableBranchIds, requireTenantContext } from "@/modules/access";
import { getOnboarding, getSetupChecklist } from "@/modules/onboarding";
import { listBranchesInScope, readOrganization } from "@/modules/tenancy";
import { publicPageUrl } from "@/lib/public-url";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await requireTenantContext();
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const sees = ctx.kind === "admin" || can(ctx, "settings.view");
  const [org, outlets, checklist, onboarding] = await Promise.all([
    readOrganization(scope),
    listBranchesInScope(scope),
    sees ? getSetupChecklist(ctx) : Promise.resolve(null),
    ctx.kind === "admin" ? getOnboarding(ctx) : Promise.resolve(null),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={org?.name ?? "Overview"}
        description="Today at a glance. More arrives here as you set up tables and the menu."
        actions={
          onboarding && !onboarding.completed ? (
            <Button asChild>
              <Link href="/app/setup">Continue setup</Link>
            </Button>
          ) : null
        }
      />
      {checklist ? <SetupChecklist checklist={checklist} pageUrl={checklist.handle ? publicPageUrl(checklist.handle) : null} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{outlets.length === 1 ? "Outlet" : "Outlets"}</CardTitle>
            <CardDescription>Where your guests are served.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-1">
              {outlets.map((o) => (
                <li key={o.id}>{o.name}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
        {can(ctx, "staff.view") ? (
          <Card>
            <CardHeader>
              <CardTitle>Team</CardTitle>
              <CardDescription>Invite people and decide what they can do.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/app/team" className="font-medium text-primary underline underline-offset-4">
                Open team
              </Link>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
