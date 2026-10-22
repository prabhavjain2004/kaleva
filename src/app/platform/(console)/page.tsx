import Link from "next/link";
import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/state-panels";
import { PageHeader } from "@/components/shared/page";
import { OpenAccessDialog } from "@/components/platform/open-access-dialog";
import { SuspendTenantDialog, ReactivateTenantDialog } from "@/components/platform/suspend-dialog";
import { listTenantDirectory } from "@/modules/platform";
import { formatInZone } from "@/lib/time";
import { openAccessAction, suspendTenantAction, reactivateTenantAction } from "../actions";

export const metadata: Metadata = {
  title: "Restaurants | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/** The tenant directory: names and status with audited actions (Tech_8.1.1, UX_8.1.2, UX_8.1.3). */
export default async function PlatformHome({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const allTenants = await listTenantDirectory();
  const tenants = status ? allTenants.filter((t) => t.status === status) : allTenants;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <PageHeader
          title="Restaurants"
          description="Names and status only. Suspend or reactivate with typed confirmation, or open access with a reason."
        />
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Link
            href="/platform"
            className={`rounded-md px-3 py-1 text-xs font-medium ${
              !status
                ? "bg-primary text-primary-foreground"
                : "bg-surface-muted text-text-muted hover:text-text"
            }`}
          >
            All ({allTenants.length})
          </Link>
          <Link
            href="/platform?status=active"
            className={`rounded-md px-3 py-1 text-xs font-medium ${
              status === "active"
                ? "bg-primary text-primary-foreground"
                : "bg-surface-muted text-text-muted hover:text-text"
            }`}
          >
            Active ({allTenants.filter((t) => t.status === "active").length})
          </Link>
          <Link
            href="/platform?status=suspended"
            className={`rounded-md px-3 py-1 text-xs font-medium ${
              status === "suspended"
                ? "bg-primary text-primary-foreground"
                : "bg-surface-muted text-text-muted hover:text-text"
            }`}
          >
            Suspended ({allTenants.filter((t) => t.status === "suspended").length})
          </Link>
        </div>
      </div>

      <Card>
        {tenants.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No restaurants match"
            body="No restaurants found with the selected filter."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Restaurant</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden sm:table-cell">Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell>
                    <Badge
                      tone={
                        t.status === "active"
                          ? "success"
                          : t.status === "suspended"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {t.status === "active"
                        ? "Active"
                        : t.status === "suspended"
                          ? "Suspended"
                          : "Pending deletion"}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-text-muted sm:table-cell">
                    {formatInZone(t.createdAt, undefined, { dateStyle: "medium" })}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-2">
                      {t.status === "active" ? (
                        <SuspendTenantDialog
                          action={suspendTenantAction}
                          organizationId={t.id}
                          restaurantName={t.name}
                        />
                      ) : t.status === "suspended" ? (
                        <ReactivateTenantDialog
                          action={reactivateTenantAction}
                          organizationId={t.id}
                          restaurantName={t.name}
                        />
                      ) : null}
                      <OpenAccessDialog
                        action={openAccessAction}
                        organizationId={t.id}
                        name={t.name}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
