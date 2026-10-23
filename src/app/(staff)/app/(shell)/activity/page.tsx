import type { Metadata } from "next";
import Link from "next/link";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { forTenant, canAdminOnly, requireTenantContext } from "@/modules/access";
import { AUDIT_ACTIONS, auditFilterSchema, listAuditLogs } from "@/modules/audit";
import { getUsersByIds } from "@/modules/identity";
import { formatInZone } from "@/lib/time";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

type Search = { action?: string; person?: string; from?: string; to?: string; cursor?: string };

function describeEntity(type: string, id: string | null): string {
  const label = type.replace(/_/g, " ");
  return id ? `${label} ${id.slice(0, 8)}` : label;
}

/** The audit list (UX_1.7.1): when, who, what, which item, reason. Rows expand to show the old and new values. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireTenantContext();
  if (!canAdminOnly(ctx, "audit.view")) return <NoAccess area="Activity" />;
  const sp = await searchParams;
  const parsed = auditFilterSchema.safeParse({
    limit: 25,
    ...(sp.cursor ? { cursor: sp.cursor } : {}),
    ...(sp.action ? { action: sp.action } : {}),
    ...(sp.person ? { actorId: sp.person } : {}),
    ...(sp.from ? { from: sp.from } : {}),
    ...(sp.to ? { to: sp.to } : {}),
  });
  const filter = parsed.success ? parsed.data : auditFilterSchema.parse({ limit: 25 });
  const page = await forTenant(ctx, (tx) => listAuditLogs(tx, filter));
  const people = await getUsersByIds(page.items.filter((i) => i.actorType === "staff" && i.actorId).map((i) => i.actorId as string));
  const nextParams = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string" && v) as [string, string][]);
  if (page.nextCursor) nextParams.set("cursor", page.nextCursor);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Activity" description="A record of sensitive changes: who did what, and when. It cannot be edited." />
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-(--card-radius) border border-border bg-surface p-4">
        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto">
          <Label htmlFor="action">Type of change</Label>
          <select id="action" name="action" defaultValue={sp.action ?? ""} className="h-(--input-height) w-full max-w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base">
            <option value="">All changes</option>
            {Object.entries(AUDIT_ACTIONS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="from">From</Label>
          <Input id="from" name="from" type="date" defaultValue={sp.from ?? ""} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="to">To</Label>
          <Input id="to" name="to" type="date" defaultValue={sp.to ?? ""} />
        </div>
        <Button type="submit">Apply filters</Button>
        {sp.action || sp.from || sp.to ? (
          <Button asChild variant="ghost">
            <Link href="/app/activity">Clear</Link>
          </Button>
        ) : null}
      </form>

      {page.items.length === 0 ? (
        <Card>
          <EmptyState icon={History} title="Nothing to show" body="No changes match these filters." />
        </Card>
      ) : (
        <Card>
          <ul aria-label="Changes" className="divide-y divide-border">
            {page.items.map((row) => {
              const who = row.actorType === "platform" ? "Kaleva support" : row.actorType === "staff" ? (people.get(row.actorId ?? "")?.name ?? "A team member") : row.actorType === "customer" ? "A guest" : "The system";
              const hasDetails = row.before != null || row.after != null;
              return (
                <li key={row.id} className="p-4">
                  <details>
                    <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium">{row.actionLabel}</span>
                        <span className="text-sm text-text-muted">
                          {who} · {describeEntity(row.entityType, row.entityId)}
                        </span>
                      </span>
                      <time dateTime={row.occurredAt.toISOString()} className="font-mono text-sm text-text-muted tabular">
                        {formatInZone(row.occurredAt)}
                      </time>
                    </summary>
                    <div className="flex flex-col gap-2 pt-3 text-sm">
                      {row.reason ? (
                        <p>
                          <span className="text-text-muted">Reason: </span>
                          {row.reason}
                        </p>
                      ) : null}
                      {hasDetails ? (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="min-w-0">
                            <p className="pb-1 text-text-muted">Before</p>
                            <pre className="overflow-x-auto rounded-(--radius-control) bg-surface-sunken p-2 font-mono text-xs">{JSON.stringify(row.before ?? null, null, 2)}</pre>
                          </div>
                          <div className="min-w-0">
                            <p className="pb-1 text-text-muted">After</p>
                            <pre className="overflow-x-auto rounded-(--radius-control) bg-surface-sunken p-2 font-mono text-xs">{JSON.stringify(row.after ?? null, null, 2)}</pre>
                          </div>
                        </div>
                      ) : (
                        <p className="text-text-muted">No further details.</p>
                      )}
                      <p className="text-text-muted">Personal details are masked.</p>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {page.nextCursor ? (
        <div>
          <Button asChild variant="outline">
            <Link href={`/app/activity?${nextParams.toString()}`}>Show older changes</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
