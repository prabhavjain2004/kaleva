import type { Metadata } from "next";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { CancelInvitation, InviteDialog, MemberMenu, type MemberRow } from "@/components/staff/team-actions";
import { can, listPermissionSets, listTeam, reachableBranchIds, requireTenantContext } from "@/modules/access";
import { listBranchesInScope, readOrganization } from "@/modules/tenancy";
import {
  changeAccessAction,
  deactivateMemberAction,
  inviteAction,
  reactivateMemberAction,
  revokeInvitationAction,
  setMemberKindAction,
} from "../../actions";

export const metadata: Metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const ctx = await requireTenantContext();
  if (!can(ctx, "staff.view")) return <NoAccess area="Team" />;
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const canManage = ctx.kind === "admin" || can(ctx, "staff.manage");
  const [team, levels, outlets, org] = await Promise.all([
    listTeam(ctx),
    canManage ? listPermissionSets(ctx) : Promise.resolve([]),
    listBranchesInScope(scope),
    readOrganization(scope),
  ]);
  const outletName = new Map(outlets.map((o) => [o.id, o.name]));
  const multi = org?.outletMode === "multi" || outlets.length > 1;
  const scopeText = (a: { allBranches: boolean; branchIds: string[] }) =>
    a.allBranches ? "All outlets" : a.branchIds.map((b) => outletName.get(b) ?? "Outlet").join(", ");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Team"
        description="Everyone who works in this restaurant, and what they can do."
        actions={
          canManage ? (
            <InviteDialog
              action={inviteAction}
              levels={levels.map((l) => ({ id: l.id, name: l.name }))}
              outlets={outlets.map((o) => ({ id: o.id, name: o.name }))}
              canInviteAdmin={ctx.kind === "admin"}
            />
          ) : null
        }
      />
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Access level</TableHead>
              {multi ? <TableHead className="hidden md:table-cell">Outlets</TableHead> : null}
              <TableHead>Status</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {team.members.map((m) => {
              const first = m.assignments[0];
              const row: MemberRow = {
                userId: m.userId,
                name: m.name,
                kind: m.kind,
                isOwner: m.isOwner,
                status: m.status,
                isSelf: m.userId === ctx.userId,
                assignment: first ? { id: first.id, permissionSetId: first.permissionSetId, allBranches: first.allBranches, branchIds: first.branchIds } : null,
              };
              return (
                <TableRow key={m.userId}>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-medium">{m.name}</span>
                      <span className="text-sm text-text-muted">{m.email}</span>
                    </div>
                  </TableCell>
                  <TableCell>{m.kind === "admin" ? (m.isOwner ? "Owner (Admin)" : "Admin") : m.assignments.map((a) => a.permissionSetName).join(", ") || "No access yet"}</TableCell>
                  {multi ? (
                    <TableCell className="hidden text-text-muted md:table-cell">{m.kind === "admin" ? "All outlets" : m.assignments.map(scopeText).join("; ") || "None"}</TableCell>
                  ) : null}
                  <TableCell>
                    <Badge tone={m.status === "active" ? "success" : "neutral"}>{m.status === "active" ? "Active" : "Deactivated"}</Badge>
                  </TableCell>
                  <TableCell>
                    <MemberMenu
                      member={row}
                      levels={levels.map((l) => ({ id: l.id, name: l.name }))}
                      outlets={outlets.map((o) => ({ id: o.id, name: o.name }))}
                      canManage={canManage}
                      canMakeAdmin={ctx.kind === "admin"}
                      change={changeAccessAction}
                      deactivate={deactivateMemberAction}
                      reactivate={reactivateMemberAction}
                      setKind={setMemberKindAction}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
            {team.invitations.map((i) => (
              <TableRow key={i.id}>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">{i.email}</span>
                    <span className="text-sm text-text-muted">{i.status === "invited" ? "Waiting to accept" : "Invitation expired"}</span>
                  </div>
                </TableCell>
                <TableCell>{i.kind === "admin" ? "Admin" : (i.permissionSetName ?? "Team member")}</TableCell>
                {multi ? <TableCell className="hidden md:table-cell" /> : null}
                <TableCell>
                  <Badge tone={i.status === "invited" ? "info" : "warning"}>{i.status === "invited" ? "Invited" : "Expired"}</Badge>
                </TableCell>
                <TableCell>{canManage ? <CancelInvitation action={revokeInvitationAction} invitationId={i.id} email={i.email} /> : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {team.members.length === 0 && team.invitations.length === 0 ? (
          <EmptyState icon={Users} title="No team yet" body="Invite the people who work with you." />
        ) : null}
      </Card>
    </div>
  );
}
