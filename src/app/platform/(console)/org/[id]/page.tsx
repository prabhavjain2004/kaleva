import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { Lock } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page";
import { EndAccessForm } from "@/components/platform/end-access-form";
import { isAppError } from "@/lib/errors";
import { isUuid } from "@/lib/id";
import { formatInZone } from "@/lib/time";
import { currentPlatformAdmin, readTenantData } from "@/modules/platform";
import { endAccessAction } from "../../../actions";

export const metadata: Metadata = {
  title: "Restaurant | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Read-only view of one restaurant, reachable only through a live support grant. Every load is audited,
 * and the data comes through the platform role scoped to this organisation.
 */
export default async function PlatformOrgPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ grant?: string }>;
}) {
  const { id } = await params;
  const { grant } = await searchParams;
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");
  if (!isUuid(id)) notFound();
  if (!grant || !isUuid(grant)) {
    return (
      <Alert tone="warning" title="Access is not open">
        Open access from the restaurant list. You will be asked for a reason.
      </Alert>
    );
  }
  type Summary = {
    name: string;
    outlets: number;
    members: number;
    levels: number;
    openInvites: number;
    grantEnds: Date;
  };
  const summary: Summary | null = await readTenantData(
    admin.id,
    grant,
    "organisation summary",
    async (tx, orgId) => {
      if (orgId !== id) throw new Error("grant-mismatch");
      const r = await tx.execute(sql`select
      (select name from organizations where id = ${orgId}) as name,
      (select count(*)::int from branches) as outlets,
      (select count(*)::int from organization_memberships where status = 'active') as members,
      (select count(*)::int from permission_sets) as levels,
      (select count(*)::int from invitations where used_at is null and revoked_at is null and expires_at > now()) as open_invites,
      (select expires_at from support_access_grants where id = ${grant}) as grant_ends`);
      const row = r.rows[0] as {
        name: string;
        outlets: number;
        members: number;
        levels: number;
        open_invites: number;
        grant_ends: string;
      };
      return {
        name: row.name,
        outlets: row.outlets,
        members: row.members,
        levels: row.levels,
        openInvites: row.open_invites,
        grantEnds: new Date(row.grant_ends),
      };
    },
  ).catch((e: unknown) => {
    if (
      (e instanceof Error && e.message === "grant-mismatch") ||
      (isAppError(e) && e.code === "forbidden")
    )
      return null;
    throw e;
  });
  if (!summary) {
    return (
      <Alert tone="warning" title="This access has ended">
        Open access again from the restaurant list, with a reason.
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={summary.name}
        description={`Read-only. Access ends at ${formatInZone(summary.grantEnds)}. Every view is recorded and the owner was told.`}
        actions={<EndAccessForm action={endAccessAction} grantId={grant} />}
      />
      <Alert tone="info" title="Support access">
        <span className="inline-flex items-center gap-1">
          <Lock className="size-4" aria-hidden="true" /> You can look but not change anything.
        </span>
      </Alert>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Outlets", summary.outlets],
          ["Active team members", summary.members],
          ["Access levels", summary.levels],
          ["Open invitations", summary.openInvites],
        ].map(([label, value]) => (
          <Card key={String(label)}>
            <CardHeader>
              <CardTitle className="text-base font-medium text-text-muted">{label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-mono text-3xl tabular">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Button asChild variant="ghost" className="w-fit">
        <Link href="/platform">Back to restaurants</Link>
      </Button>
    </div>
  );
}
