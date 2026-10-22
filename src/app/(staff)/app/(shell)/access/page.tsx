import type { Metadata } from "next";
import Link from "next/link";
import { Plus, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { TemplateMenu } from "@/components/staff/template-menu";
import { PERMISSION_TEMPLATES, listPermissionSets, requireTenantContext } from "@/modules/access";
import { formatInZone } from "@/lib/time";
import { createFromTemplateAction } from "../../actions";

export const metadata: Metadata = { title: "Access levels" };
export const dynamic = "force-dynamic";

export default async function AccessLevelsPage() {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Access levels" />;
  const sets = await listPermissionSets(ctx);
  const templates = PERMISSION_TEMPLATES.filter((t) => t.module !== "inventory").map(
    ({ key, name, description }) => ({ key, name, description }),
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Access levels"
        description="An access level is a named list of what someone can do. Give it to team members when you invite them."
        actions={
          <>
            <TemplateMenu action={createFromTemplateAction} templates={templates} />
            <Button asChild>
              <Link href="/app/access/new">
                <Plus aria-hidden="true" /> New access level
              </Link>
            </Button>
          </>
        }
      />
      {sets.length === 0 ? (
        <Card>
          <EmptyState icon={ShieldCheck} title="No access levels yet" body="Start from a template or create your own." />
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Description</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead className="hidden md:table-cell">Last changed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sets.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <Link href={`/app/access/${s.id}`} className="font-medium text-primary underline underline-offset-4">
                      {s.name}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden max-w-sm text-text-muted sm:table-cell">{s.description}</TableCell>
                  <TableCell className="text-right font-mono tabular">{s.memberCount}</TableCell>
                  <TableCell className="hidden text-text-muted md:table-cell">
                    {formatInZone(s.updatedAt, undefined, { dateStyle: "medium" })}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
