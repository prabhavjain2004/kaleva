import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/state-panels";
import { PageHeader } from "@/components/shared/page";
import { OpenAccessDialog } from "@/components/platform/open-access-dialog";
import { listTenantDirectory } from "@/modules/platform";
import { formatInZone } from "@/lib/time";
import { openAccessAction } from "../actions";

export const metadata: Metadata = { title: "Restaurants | Platform", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** The tenant directory: names and status only. A restaurant's private data needs audited access. */
export default async function PlatformHome() {
  const tenants = await listTenantDirectory();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Restaurants" description="Names and status only. To look at anything private, open access with a reason." />
      <Card>
        {tenants.length === 0 ? (
          <EmptyState icon={Building2} title="No restaurants yet" body="They appear here when owners create them." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Restaurant</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden sm:table-cell">Created</TableHead>
                <TableHead className="w-32">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.name}</TableCell>
                  <TableCell>
                    <Badge tone={t.status === "active" ? "success" : "warning"}>{t.status === "active" ? "Active" : t.status === "suspended" ? "Suspended" : "Pending deletion"}</Badge>
                  </TableCell>
                  <TableCell className="hidden text-text-muted sm:table-cell">{formatInZone(t.createdAt, undefined, { dateStyle: "medium" })}</TableCell>
                  <TableCell>
                    <OpenAccessDialog action={openAccessAction} organizationId={t.id} name={t.name} />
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
