// Table objects tests need for arranging or inspecting data. Tests may reach into schemas;
// application code must go through module indexes.
export { invitations as invitationsTableForTests } from "../../src/modules/access/schema";
export {
  organizationMemberships,
  organizations,
  branches,
  sessionOrganizations,
} from "../../src/modules/tenancy/schema";
export { users, sessions, accounts, verifications } from "../../src/modules/identity/schema";
export { auditLogs } from "../../src/modules/audit/schema";
export {
  platformAdmins,
  platformSessions,
  supportAccessGrants,
} from "../../src/modules/platform/schema";
