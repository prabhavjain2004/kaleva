import Link from "next/link";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page";
import { ActivityList } from "@/components/platform/activity-list";
import { AUDIT_ACTIONS } from "@/modules/audit";
import { listPlatformActivity } from "@/modules/platform";

export const metadata: Metadata = {
  title: "Activity | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/** The kinds of action platform administrators take, so the log can be narrowed to one. */
const FILTERABLE = [
  "platform.sign_in",
  "platform.sign_in_failed",
  "support_access.granted",
  "support_access.used",
  "support_access.revoked",
  "tenant.suspended",
  "tenant.reactivated",
  "subscription.plan_changed",
  "subscription.trial_extended",
  "feature_flag_override.updated",
  "system_config.updated",
  "platform_admin.created",
  "platform_admin.status_changed",
  "platform_admin.sessions_revoked",
  "platform_admin.password_changed",
] as const;

/** Everything the platform team has done, newest first: sign-ins, support access, suspensions, plan changes and settings. */
export default async function PlatformActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string }>;
}) {
  const { action = "" } = await searchParams;
  const known = (FILTERABLE as readonly string[]).includes(action) ? action : "";
  const rows = await listPlatformActivity({ action: known });
  const words = AUDIT_ACTIONS as Record<string, string>;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Activity"
        description="Every action by the platform team. Restaurants can see when their own data was opened."
      />
      <form method="get" className="flex flex-wrap items-end gap-3" role="search">
        <label className="flex min-w-64 flex-col gap-1 text-sm font-medium">
          Kind of action
          <select
            name="action"
            defaultValue={known}
            className="h-10 rounded-(--button-radius) border border-border-strong bg-surface px-3 text-base font-normal"
          >
            <option value="">Everything</option>
            {FILTERABLE.map((a) => (
              <option key={a} value={a}>
                {words[a] ?? a}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">Apply</Button>
        {known ? (
          <Button asChild variant="ghost">
            <Link href="/platform/activity">Clear</Link>
          </Button>
        ) : null}
      </form>
      <Card>
        <CardContent className="pt-4">
          <ActivityList rows={rows} />
          {rows.length === 200 ? (
            <p className="pt-3 text-sm text-text-muted">
              Showing the latest 200. Narrow by kind of action to see older ones.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
