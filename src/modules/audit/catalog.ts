/**
 * The catalogue of audited actions (Tech_1.7.3). Every sensitive operation writes one of these
 * in the same transaction as the change. A test checks that audit() accepts only listed actions
 * and that each sensitive operation in the product has an entry. Later phases append here.
 */
export const AUDIT_ACTIONS = {
  // Identity and sessions
  "auth.password_reset": "Password was reset",
  "auth.sessions_revoked": "All sessions of a person were ended",

  // Tenancy
  "organization.created": "Restaurant was created",
  "organization.updated": "Restaurant details were changed",
  "organization.switched": "Active restaurant was switched",
  "branch.created": "Outlet was added",
  "branch.updated": "Outlet details were changed",

  // Access
  "permission_set.created": "Access level was created",
  "permission_set.updated": "Access level was changed",
  "permission_set.deleted": "Access level was deleted",
  "staff_assignment.created": "Access level was given to a team member",
  "staff_assignment.updated": "A team member's access was changed",
  "staff_assignment.removed": "A team member's access was removed",
  "membership.deactivated": "Team member was deactivated",
  "membership.reactivated": "Team member was reactivated",
  "membership.promoted": "Team member was made an Admin",
  "membership.demoted": "Admin was made a team member",
  "invitation.created": "Invitation was sent",
  "invitation.revoked": "Invitation was cancelled",
  "invitation.accepted": "Invitation was accepted",

  // Platform
  "platform.sign_in": "Platform administrator signed in",
  "platform.sign_in_failed": "Platform sign-in failed",
  "support_access.granted": "Support access was opened",
  "support_access.used": "Support access was used to read data",
  "support_access.revoked": "Support access was closed",
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export function isAuditAction(value: string): value is AuditAction {
  return Object.hasOwn(AUDIT_ACTIONS, value);
}
