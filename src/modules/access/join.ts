import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { adoptOrganization } from "@/lib/db/scope";
import { audit } from "@/modules/audit";
import { createMembership, findMembership, updateMembership } from "@/modules/tenancy";
import {
  invitations,
  staffAssignmentBranches,
  staffAssignmentStations,
  staffAssignments,
} from "./schema";

export type InvitationRow = typeof invitations.$inferSelect;

/**
 * Turns a claimed invitation into a membership and the access it carried. The caller has already proved the person owns the
 * invited address and has claimed the invitation (`used_at`) in the same transaction, so two requests cannot both join.
 * Returns `already` when the person is on the team, and then changes nothing.
 */
export async function joinFromInvitation(
  tx: Tx,
  inv: InvitationRow,
  userId: string,
  via: "link" | "email",
): Promise<"joined" | "already"> {
  await adoptOrganization(tx, inv.organizationId);
  const existing = await findMembership(tx, userId, inv.organizationId);
  if (existing?.status === "active") return "already";
  let membershipId: string;
  if (existing) {
    await updateMembership(tx, existing.id, {
      status: "active",
      kind: inv.kind as "admin" | "staff",
    });
    membershipId = existing.id;
    await tx.delete(staffAssignments).where(eq(staffAssignments.userId, userId));
  } else {
    const m = await createMembership(tx, {
      userId,
      organizationId: inv.organizationId,
      kind: inv.kind as "admin" | "staff",
    });
    membershipId = m.id;
  }
  if (inv.kind === "staff" && inv.permissionSetId) {
    const [a] = await tx
      .insert(staffAssignments)
      .values({
        organizationId: inv.organizationId,
        userId,
        permissionSetId: inv.permissionSetId,
        allBranches: inv.allBranches,
      })
      .returning({ id: staffAssignments.id });
    if (!a) throw new Error("Assignment insert returned no row");
    if (!inv.allBranches && inv.branchIds.length > 0) {
      await tx.insert(staffAssignmentBranches).values(
        inv.branchIds.map((branchId) => ({
          assignmentId: a.id,
          branchId,
          organizationId: inv.organizationId,
        })),
      );
    }
    if (inv.stationIds.length > 0) {
      await tx.insert(staffAssignmentStations).values(
        inv.stationIds.map((stationId) => ({
          assignmentId: a.id,
          stationId,
          organizationId: inv.organizationId,
        })),
      );
    }
  }
  await audit(tx, {
    organizationId: inv.organizationId,
    actor: { type: "staff", id: userId },
    action: "invitation.accepted",
    entity: { type: "invitation", id: inv.id },
    after: { membershipId, kind: inv.kind, via },
  });
  return "joined";
}
