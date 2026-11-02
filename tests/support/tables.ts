// Table objects tests need for arranging or inspecting data. Tests may reach into schemas;
// application code must go through module indexes.
export { invitations as invitationsTableForTests } from "../../src/modules/access/schema";
export {
  organizationMemberships,
  organizations,
  branches,
  sessionOrganizations,
} from "../../src/modules/tenancy/schema";
export {
  users,
  sessions,
  accounts,
  verifications,
  customerUsers,
  customerSessions,
  customerAccounts,
  customerVerifications,
} from "../../src/modules/identity/schema";
export { auditLogs } from "../../src/modules/audit/schema";
export { customerAccountLinks } from "../../src/modules/crm/schema";
export {
  platformAdmins,
  platformSessions,
  supportAccessGrants,
} from "../../src/modules/platform/schema";
export { branchSettings, counters } from "../../src/modules/tenancy/schema";
export { stations } from "../../src/modules/stations/schema";
export { areas, tables, qrCredentials } from "../../src/modules/tables/schema";
export { handles, publicPageSettings } from "../../src/modules/publicpage/schema";
export { taxRates } from "../../src/modules/taxes/schema";
export {
  itemModifierGroups,
  itemVariants,
  menuCategories,
  menuItems,
  modifierGroups,
  modifiers,
} from "../../src/modules/menu/schema";
export { mediaAssets } from "../../src/modules/media/schema";
export {
  orderLines,
  orderStatusHistory,
  orders,
  sessionParticipants,
  tableSessions,
} from "../../src/modules/orders/schema";
export { outboxEvents } from "../../src/lib/outbox/schema";
export { idempotencyRecords } from "../../src/lib/idempotency/schema";
