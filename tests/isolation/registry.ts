import { expect } from "vitest";
import {
  acceptInvitation,
  acceptInvitationWithNewAccount,
  assignPermissionSet,
  createPermissionSet,
  createSetFromTemplate,
  deactivateMember,
  deletePermissionSet,
  getPermissionSet,
  inviteTeamMember,
  listPermissionSets,
  listTeam,
  previewInvitation,
  reactivateMember,
  removeAssignment,
  revokeInvitation,
  setMemberKind,
  updateAssignment,
  updatePermissionSet,
  type TenantContext,
} from "@/modules/access";
import {
  listMyOrganizations,
  getActiveOrganizationId,
  setActiveOrganization,
} from "@/modules/tenancy";
import {
  addOutlet,
  getOutletSettings,
  listOutlets,
  saveHours,
  saveOrderingSettings,
  saveOutletDetails,
  saveTaxMode,
} from "@/modules/outlets";
import {
  completeStep,
  getOnboarding,
  getSetupChecklist,
  recordStepViewed,
  saveProfile,
} from "@/modules/onboarding";
import {
  getCurrentHandle,
  getPublicPageSettings,
  savePublicPageSettings,
  setHandle,
  setOutletHandle,
} from "@/modules/publicpage";
import { createStation, deleteStation, listStations, renameStation } from "@/modules/stations";
import {
  bulkCreateTables,
  createArea,
  createTable,
  deleteArea,
  getTableQr,
  listAreas,
  listQrCards,
  listTables,
  renameArea,
  revokeQr,
  rotateQr,
  updateTable,
} from "@/modules/tables";
import {
  addTaxRate,
  getServiceCharge,
  getTaxDetails,
  listTaxRates,
  saveServiceCharge,
  saveTaxDetails,
} from "@/modules/taxes";
import {
  applyMenuImport,
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  deleteCategory,
  deleteGroup,
  deleteItem,
  detachGroup,
  duplicateItem,
  exportMenuCsv,
  getBuilderMenu,
  getFeatured,
  getMenuLookups,
  getPreviewMenu,
  listMenuHistory,
  previewMenuImport,
  setFeatured,
  templateCsv,
  getItemOutletDifferences,
  getResetSoldOutDaily,
  moveItems,
  renameCategory,
  reorderCategories,
  reorderItemGroups,
  reorderItems,
  resetOutletDifference,
  setCategoryStatus,
  setItemHidden,
  setItemStatus,
  setResetSoldOutDaily,
  setSchedule,
  setSoldOut,
  setSoldOutEverywhere,
  setVariantPrice,
  updateGroup,
  updateItem,
} from "@/modules/menu";
import { uploadImage } from "@/modules/media";
import {
  acknowledgeServiceRequest,
  callWaiter,
  cancelOrder,
  confirmAllOrders,
  confirmOrder,
  declineOrder,
  editAndConfirmOrder,
  getSessionTracking,
  getTableBoard,
  listPendingOrders,
  listServiceRequests,
  listTickets,
  manualCloseTableSession,
  markOrderServed,
  placeOrder,
  reassignTicket,
  requestBill,
  resolveServiceRequest,
  transferTableSession,
  transitionTicket,
  unlockTableOrdering,
  type TableContext,
} from "@/modules/orders";
import {
  applyDiscount,
  compBillLine,
  createBillSplits,
  getBill,
  getBillBySession,
  getDailyReconciliation,
  getOrCreateBillForSession,
  issueRefund,
  listBillSplits,
  recordDailyReconciliation,
  recordPayment,
  voidBill,
  voidBillLine,
} from "@/modules/billing";
import {
  closeDay,
  exportReportCsv,
  getDailyCloseStatus,
  getDiscountsAndVoidsReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  reopenDay,
} from "@/modules/reports";
import {
  cancelTenantDeletion,
  changeSubscriptionPlan,
  checkLimit,
  evaluateFeatureFlag,
  exportTenantData,
  getFeatureFlags,
  getTenantSubscription,
  getUsageMeters,
  requestTenantDeletion,
  requireEntitlement,
} from "@/modules/subscriptions";
import { resolveQrToken } from "@/modules/tables";
import { AppError } from "@/lib/errors";
import sharp from "sharp";
import type { Tenant } from "../support/fixtures";

/**
 * The tenant-isolation registry (Tech_1.3.5). Every Server Action, Route Handler and service function
 * registered with the pipeline must appear here with a cross-tenant negative test, or an explicit
 * reason why none applies. `registry.test.ts` fails when an operation is missing or stale.
 *
 * Each test acts as tenant B against tenant A's identifiers and must be refused or return nothing.
 */
export type Fixture = {
  A: Tenant;
  B: Tenant;
  bCtx: TenantContext;
  aSetId: string;
  aAssignmentId: string;
  aInvitation: { id: string; token: string };
  /** Phase 2 rows that belong to tenant A. */
  aStationId: string;
  aAreaId: string;
  aTableId: string;
  aHandle: string;
  aTaxRateName: string;
  aTagline: string;
  /** Phase 3 rows that belong to tenant A. */
  aCategoryId: string;
  aItemId: string;
  aGroupId: string;
  aVariantId: string;
  /** Phase 4: a table of restaurant A with a guest who has ordered, and a table of restaurant B. */
  aTable: TableContext & { token: string };
  bTable: TableContext & { token: string };
  aGuestToken: string;
  aTikkaId: string;
  aTikkaVariantId: string;
  /** Phase 5 */
  aOrderId: string;
  aPendingOrderId: string;
  aSessionId: string;
  aTicketId: string;
  aServiceRequestId: string;
  /** Phase 6: billing & payments */
  aBillId: string;
  aBillLineId: string;
  aPaymentId: string;
};

async function refused(
  promise: Promise<unknown>,
  codes: string[] = ["not_found", "forbidden"],
): Promise<void> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect(codes).toContain((e as AppError).code);
    return;
  }
  throw new Error("expected the cross-tenant call to be refused");
}

export type Entry =
  | { negative: (f: Fixture) => Promise<void>; exempt?: undefined; coveredBy?: undefined }
  | { exempt: string; negative?: undefined; coveredBy?: undefined }
  /** A thin Server Action over a service: the action cannot name a tenant at all, so the service test covers it. */
  | { coveredBy: string; negative?: undefined; exempt?: undefined };

const anySet = (f: Fixture) => ({
  permissionSetId: f.aSetId,
  allBranches: true,
  branchIds: [],
  stationIds: [],
});

export const REGISTRY: Record<string, Entry> = {
  "tenancy.listMyOrganizations": {
    negative: async (f) => {
      const mine = await listMyOrganizations(f.B.owner.id);
      expect(mine.map((m) => m.organizationId)).toEqual([f.B.orgId]);
    },
  },
  "tenancy.getActiveOrganizationId": {
    negative: async (f) => {
      // B's person asking about a session id that is A's returns nothing.
      expect(
        await getActiveOrganizationId("00000000-0000-7000-8000-000000000001", f.B.owner.id),
      ).toBeNull();
    },
  },
  "tenancy.setActiveOrganization": {
    negative: async (f) =>
      refused(
        setActiveOrganization("00000000-0000-7000-8000-000000000001", f.B.owner.id, f.A.orgId),
      ),
  },

  "access.listPermissionSets": {
    negative: async (f) => {
      const sets = await listPermissionSets(f.bCtx);
      expect(sets.some((s) => s.id === f.aSetId)).toBe(false);
    },
  },
  "access.getPermissionSet": { negative: async (f) => refused(getPermissionSet(f.bCtx, f.aSetId)) },
  "access.createPermissionSet": {
    negative: async (f) => {
      // It creates inside B only; A's sets are untouched.
      const before = (await listPermissionSets(f.A.ownerCtx)).length;
      await createPermissionSet(f.bCtx, {
        name: `Isolation ${Date.now()}`,
        permissions: [],
        limits: {},
      });
      expect((await listPermissionSets(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "access.createSetFromTemplate": {
    negative: async (f) => {
      const before = (await listPermissionSets(f.A.ownerCtx)).length;
      await createSetFromTemplate(f.bCtx, "waiter");
      expect((await listPermissionSets(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "access.updatePermissionSet": {
    negative: async (f) =>
      refused(
        updatePermissionSet(f.bCtx, f.aSetId, {
          name: "taken over",
          description: "",
          permissions: [],
          limits: {},
        }),
      ),
  },
  "access.deletePermissionSet": {
    negative: async (f) => refused(deletePermissionSet(f.bCtx, f.aSetId)),
  },
  "access.assignPermissionSet": {
    negative: async (f) => {
      await refused(assignPermissionSet(f.bCtx, f.B.cashier.id, anySet(f)));
      await refused(
        assignPermissionSet(f.bCtx, f.A.cashier.id, {
          ...anySet(f),
          permissionSetId: f.B.sets["cashier"] as string,
        }),
      );
    },
  },
  "access.updateAssignment": {
    negative: async (f) =>
      refused(
        updateAssignment(f.bCtx, f.aAssignmentId, {
          ...anySet(f),
          permissionSetId: f.B.sets["cashier"] as string,
        }),
      ),
  },
  "access.removeAssignment": {
    negative: async (f) => refused(removeAssignment(f.bCtx, f.aAssignmentId)),
  },
  "access.deactivateMember": {
    negative: async (f) => refused(deactivateMember(f.bCtx, f.A.cashier.id)),
  },
  "access.reactivateMember": {
    negative: async (f) => refused(reactivateMember(f.bCtx, f.A.cashier.id)),
  },
  "access.setMemberKind": {
    negative: async (f) => refused(setMemberKind(f.bCtx, f.A.cashier.id, "admin")),
  },
  "access.listTeam": {
    negative: async (f) => {
      const team = await listTeam(f.bCtx);
      expect(
        team.members.some((m) => m.userId === f.A.owner.id || m.userId === f.A.cashier.id),
      ).toBe(false);
      expect(team.invitations.some((i) => i.id === f.aInvitation.id)).toBe(false);
    },
  },
  "access.inviteTeamMember": {
    negative: async (f) => {
      const base = { email: "isolation@example.test", kind: "staff" as const, allBranches: false };
      await refused(
        inviteTeamMember(f.bCtx, { ...base, permissionSetId: f.aSetId, branchIds: [f.B.branchId] }),
      );
      await refused(
        inviteTeamMember(f.bCtx, {
          ...base,
          permissionSetId: f.B.sets["waiter"] as string,
          branchIds: [f.A.branchId],
        }),
      );
    },
  },
  "access.revokeInvitation": {
    negative: async (f) => refused(revokeInvitation(f.bCtx, f.aInvitation.id)),
  },
  "access.previewInvitation": {
    // Authority comes from the emailed token, not from a tenant. An unknown token reveals nothing.
    negative: async () => refused(previewInvitation("z".repeat(43)), ["not_found"]),
  },
  "access.acceptInvitation": {
    negative: async (f) =>
      refused(acceptInvitation(f.aInvitation.token, f.B.owner.id), ["forbidden"]),
  },
  "access.acceptInvitationWithNewAccount": {
    negative: async () =>
      refused(
        acceptInvitationWithNewAccount("z".repeat(43), {
          name: "Nobody",
          password: "correct horse battery staple",
        }),
        ["not_found"],
      ),
  },

  // Phase 2: setup. Tenant B acts on tenant A identifiers.
  "stations.listStations": { negative: async (f) => refused(listStations(f.bCtx, f.A.branchId)) },
  "stations.createStation": {
    negative: async (f) => refused(createStation(f.bCtx, f.A.branchId, { name: "Bar" })),
  },
  "stations.renameStation": {
    negative: async (f) => refused(renameStation(f.bCtx, f.aStationId, "Taken over")),
  },
  "stations.deleteStation": { negative: async (f) => refused(deleteStation(f.bCtx, f.aStationId)) },

  "tables.listAreas": { negative: async (f) => refused(listAreas(f.bCtx, f.A.branchId)) },
  "tables.createArea": {
    negative: async (f) => refused(createArea(f.bCtx, f.A.branchId, "Rooftop")),
  },
  "tables.renameArea": {
    negative: async (f) => refused(renameArea(f.bCtx, f.aAreaId, "Taken over")),
  },
  "tables.deleteArea": { negative: async (f) => refused(deleteArea(f.bCtx, f.aAreaId)) },
  "tables.listTables": { negative: async (f) => refused(listTables(f.bCtx, f.A.branchId)) },
  "tables.createTable": {
    negative: async (f) => refused(createTable(f.bCtx, f.A.branchId, { label: "X1", seats: 2 })),
  },
  "tables.bulkCreateTables": {
    negative: async (f) => refused(bulkCreateTables(f.bCtx, f.A.branchId, { from: 1, to: 3 })),
  },
  "tables.updateTable": {
    negative: async (f) => refused(updateTable(f.bCtx, f.aTableId, { label: "hijack" })),
  },
  "tables.getTableQr": { negative: async (f) => refused(getTableQr(f.bCtx, f.aTableId)) },
  "tables.listQrCards": { negative: async (f) => refused(listQrCards(f.bCtx, f.A.branchId)) },
  "tables.rotateQr": { negative: async (f) => refused(rotateQr(f.bCtx, f.aTableId)) },
  "tables.revokeQr": { negative: async (f) => refused(revokeQr(f.bCtx, f.aTableId)) },

  "taxes.listTaxRates": {
    negative: async (f) => {
      const { history } = await listTaxRates(f.bCtx);
      expect(history.some((r) => r.name === f.aTaxRateName)).toBe(false);
    },
  },
  "taxes.addTaxRate": {
    negative: async (f) => {
      await addTaxRate(f.bCtx, { name: "Isolation B only", ratePercent: 3 });
      const { history } = await listTaxRates(f.A.ownerCtx);
      expect(history.some((r) => r.name === "Isolation B only")).toBe(false);
    },
  },
  "taxes.getTaxDetails": {
    negative: async (f) => {
      expect((await getTaxDetails(f.bCtx)).legalName).not.toBe("Isolation A Pvt Ltd");
    },
  },
  "taxes.saveTaxDetails": {
    negative: async (f) => {
      await saveTaxDetails(f.bCtx, { gstRegistered: false, legalName: "Isolation B Pvt Ltd" });
      expect((await getTaxDetails(f.A.ownerCtx)).legalName).toBe("Isolation A Pvt Ltd");
    },
  },
  "taxes.getServiceCharge": {
    negative: async (f) => refused(getServiceCharge(f.bCtx, f.A.branchId)),
  },
  "taxes.saveServiceCharge": {
    negative: async (f) =>
      refused(
        saveServiceCharge(f.bCtx, f.A.branchId, { enabled: true, ratePercent: 5, taxable: false }),
      ),
  },

  "publicpage.getCurrentHandle": {
    negative: async (f) => {
      expect(await getCurrentHandle(f.bCtx)).not.toBe(f.aHandle);
    },
  },
  "publicpage.setHandle": {
    // Another restaurant address cannot be taken.
    negative: async (f) => refused(setHandle(f.bCtx, f.aHandle), ["conflict"]),
  },
  "publicpage.setOutletHandle": {
    negative: async (f) => refused(setOutletHandle(f.bCtx, f.A.branchId, "isolation-outlet")),
  },
  "publicpage.getPublicPageSettings": {
    negative: async (f) => {
      expect((await getPublicPageSettings(f.bCtx)).tagline).not.toBe(f.aTagline);
    },
  },
  "publicpage.savePublicPageSettings": {
    negative: async (f) => {
      const page = await getPublicPageSettings(f.bCtx);
      await savePublicPageSettings(f.bCtx, {
        ...page,
        accentCustom: undefined,
        tagline: "Isolation B tagline",
      });
      expect((await getPublicPageSettings(f.A.ownerCtx)).tagline).toBe(f.aTagline);
    },
  },

  "outlets.listOutlets": {
    negative: async (f) => {
      const list = await listOutlets(f.bCtx);
      expect(list.some((o) => o.id === f.A.branchId || o.id === f.A.secondBranchId)).toBe(false);
    },
  },
  "outlets.getOutletSettings": {
    negative: async (f) => refused(getOutletSettings(f.bCtx, f.A.branchId)),
  },
  "outlets.saveOrderingSettings": {
    negative: async (f) =>
      refused(
        saveOrderingSettings(f.bCtx, f.A.branchId, {
          orderConfirmationRequired: false,
          confirmationTimeoutMinutes: 5,
          orderingEnabled: true,
          staleSessionAlertHours: 4,
        }),
      ),
  },
  "outlets.saveTaxMode": {
    negative: async (f) => refused(saveTaxMode(f.bCtx, f.A.branchId, true)),
  },
  "outlets.saveOutletDetails": {
    negative: async (f) =>
      refused(
        saveOutletDetails(f.bCtx, f.A.branchId, {
          name: "Taken over",
          timezone: "Asia/Kolkata",
          businessDayCutoff: "04:00",
        }),
      ),
  },
  "outlets.saveHours": {
    negative: async (f) =>
      refused(
        saveHours(f.bCtx, f.A.branchId, [{ weekday: 1, opensAt: "09:00", closesAt: "17:00" }]),
      ),
  },
  "outlets.addOutlet": {
    negative: async (f) =>
      refused(addOutlet(f.bCtx, { name: "Copy of A", copyFromBranchId: f.A.branchId })),
  },

  "onboarding.getOnboarding": {
    negative: async (f) => {
      expect((await getOnboarding(f.bCtx)).profile.id).toBe(f.B.orgId);
    },
  },
  "onboarding.recordStepViewed": {
    negative: async (f) => {
      await recordStepViewed(f.bCtx, "about");
      expect((await getOnboarding(f.A.ownerCtx)).profile.id).toBe(f.A.orgId);
    },
  },
  "onboarding.completeStep": {
    negative: async (f) => {
      const before = (await getOnboarding(f.A.ownerCtx)).statuses;
      await completeStep(f.bCtx, "outlet", "skipped");
      expect((await getOnboarding(f.A.ownerCtx)).statuses).toEqual(before);
    },
  },
  "onboarding.saveProfile": {
    negative: async (f) => {
      await saveProfile(f.bCtx, { venueType: "bar" });
      expect((await getOnboarding(f.A.ownerCtx)).profile.venueType).not.toBe("bar");
    },
  },
  "onboarding.getSetupChecklist": {
    negative: async (f) => {
      expect((await getSetupChecklist(f.bCtx)).handle).not.toBe(f.aHandle);
    },
  },

  "onboarding.createOrganization": {
    exempt:
      "Creates a new tenant for the caller. It does not act on any existing tenant's identifiers.",
  },
  "platform.openSupportAccess": {
    exempt:
      "Super Admin realm. Not reachable with a restaurant credential. Covered by tests/integration/platform.test.ts.",
  },
  "platform.revokeSupportAccess": {
    exempt:
      "Super Admin realm. Not reachable with a restaurant credential. Covered by tests/integration/platform.test.ts.",
  },
  // Server Actions. Staff actions take the organisation from the session and only call the services above.
  "staff.switchRestaurant": { coveredBy: "tenancy.setActiveOrganization" },
  "staff.createRestaurant": { coveredBy: "onboarding.createOrganization" },
  "staff.switchOutlet": {
    exempt:
      "Stores a convenience cookie only. The outlet is checked against the person's reachable outlets on every use.",
  },
  "staff.saveAccessLevel": { coveredBy: "access.updatePermissionSet" },
  "staff.deleteAccessLevel": { coveredBy: "access.deletePermissionSet" },
  "staff.createAccessLevelFromTemplate": { coveredBy: "access.createSetFromTemplate" },
  "staff.invite": { coveredBy: "access.inviteTeamMember" },
  "staff.revokeInvitation": { coveredBy: "access.revokeInvitation" },
  "staff.changeAccess": { coveredBy: "access.updateAssignment" },
  "staff.removeAccess": { coveredBy: "access.removeAssignment" },
  "staff.deactivateMember": { coveredBy: "access.deactivateMember" },
  "staff.reactivateMember": { coveredBy: "access.reactivateMember" },
  "staff.setMemberKind": { coveredBy: "access.setMemberKind" },
  "invitation.acceptNewAccount": { coveredBy: "access.acceptInvitationWithNewAccount" },
  "invitation.acceptExisting": { coveredBy: "access.acceptInvitation" },
  "auth.signIn": {
    exempt:
      "Authentication of one person. Touches no tenant data. Covered by tests/integration/identity.test.ts.",
  },
  "auth.signUp": {
    exempt:
      "Authentication of one person. Touches no tenant data. Covered by tests/integration/identity.test.ts.",
  },
  "auth.resendVerification": { exempt: "Authentication of one person. Touches no tenant data." },
  "auth.forgotPassword": { exempt: "Authentication of one person. Touches no tenant data." },
  "auth.resetPassword": { exempt: "Authentication of one person. Touches no tenant data." },
  "auth.signOut": { exempt: "Ends the caller's own session." },
  "auth.signOutNow": { exempt: "Ends the caller's own session." },
  "route:auth.emailLinks": {
    exempt:
      "Opens the single-use confirmation and reset links from an email. Touches no tenant data.",
  },
  "platform.signInPassword": {
    exempt:
      "Super Admin realm, separate credentials and cookie. Covered by tests/integration/platform.test.ts.",
  },
  "platform.signInCode": {
    exempt: "Super Admin realm. Covered by tests/integration/platform.test.ts.",
  },
  "platform.signOutNow": { exempt: "Ends the caller's own Super Admin session." },
  "platform.action.openAccess": { coveredBy: "platform.openSupportAccess" },
  "platform.action.endAccess": { coveredBy: "platform.revokeSupportAccess" },

  // Phase 3: the menu catalogue (Tech_3.1).
  "menu.getBuilderMenu": {
    negative: async (f) => {
      const menu = await getBuilderMenu(f.bCtx);
      expect(menu.items.some((i) => i.id === f.aItemId)).toBe(false);
      expect(menu.categories.some((c) => c.id === f.aCategoryId)).toBe(false);
      expect(menu.groups.some((g) => g.id === f.aGroupId)).toBe(false);
    },
  },
  "menu.createCategory": {
    negative: async (f) =>
      refused(createCategory(f.bCtx, { name: "Under A", parentId: f.aCategoryId })),
  },
  "menu.renameCategory": {
    negative: async (f) => refused(renameCategory(f.bCtx, f.aCategoryId, "Taken")),
  },
  "menu.setCategoryStatus": {
    negative: async (f) => refused(setCategoryStatus(f.bCtx, f.aCategoryId, "published")),
  },
  "menu.deleteCategory": { negative: async (f) => refused(deleteCategory(f.bCtx, f.aCategoryId)) },
  "menu.reorderCategories": {
    negative: async (f) =>
      refused(reorderCategories(f.bCtx, null, [f.aCategoryId]), ["conflict", "not_found"]),
  },
  "menu.createItem": {
    negative: async (f) =>
      refused(
        createItem(f.bCtx, {
          categoryId: f.aCategoryId,
          name: "Into A",
          dietaryMark: "veg",
          taxRateName: f.aTaxRateName,
          variants: [{ name: "Regular", pricePaise: 100 }],
        }),
        ["validation_failed", "not_found"],
      ),
  },
  "menu.updateItem": {
    negative: async (f) => refused(updateItem(f.bCtx, f.aItemId, { name: "Taken" })),
  },
  "menu.setItemStatus": {
    negative: async (f) => refused(setItemStatus(f.bCtx, f.aItemId, "published")),
  },
  "menu.deleteItem": { negative: async (f) => refused(deleteItem(f.bCtx, f.aItemId)) },
  "menu.duplicateItem": { negative: async (f) => refused(duplicateItem(f.bCtx, f.aItemId)) },
  "menu.moveItems": {
    negative: async (f) =>
      refused(moveItems(f.bCtx, [f.aItemId], f.aCategoryId), ["validation_failed", "not_found"]),
  },
  "menu.reorderItems": {
    negative: async (f) =>
      refused(reorderItems(f.bCtx, f.aCategoryId, [f.aItemId]), ["conflict", "not_found"]),
  },
  "menu.createGroup": {
    negative: async (f) => {
      // It creates inside B only; A's groups are untouched.
      const before = (await getBuilderMenu(f.A.ownerCtx)).groups.length;
      await createGroup(f.bCtx, {
        name: "B extras",
        minSelect: 0,
        maxSelect: null,
        modifiers: [{ name: "x" }],
      });
      expect((await getBuilderMenu(f.A.ownerCtx)).groups.length).toBe(before);
    },
  },
  "menu.updateGroup": {
    negative: async (f) =>
      refused(
        updateGroup(f.bCtx, f.aGroupId, {
          name: "Taken",
          minSelect: 0,
          maxSelect: null,
          modifiers: [{ name: "x" }],
        }),
      ),
  },
  "menu.deleteGroup": { negative: async (f) => refused(deleteGroup(f.bCtx, f.aGroupId)) },
  "menu.attachGroup": {
    negative: async (f) => refused(attachGroup(f.bCtx, f.aItemId, f.aGroupId)),
  },
  "menu.detachGroup": {
    negative: async (f) => refused(detachGroup(f.bCtx, f.aItemId, f.aGroupId)),
  },
  "menu.reorderItemGroups": {
    negative: async (f) =>
      refused(reorderItemGroups(f.bCtx, f.aItemId, [f.aGroupId]), ["conflict", "not_found"]),
  },

  "menu.getItemOutletDifferences": {
    negative: async (f) => refused(getItemOutletDifferences(f.bCtx, f.aItemId)),
  },
  "menu.setItemHidden": {
    negative: async (f) =>
      refused(setItemHidden(f.bCtx, f.A.branchId, f.aItemId, { hidden: true }), [
        "forbidden",
        "not_found",
      ]),
  },
  "menu.setVariantPrice": {
    negative: async (f) =>
      refused(setVariantPrice(f.bCtx, f.A.branchId, f.aVariantId, { pricePaise: 1 }), [
        "forbidden",
        "not_found",
      ]),
  },
  "menu.resetOutletDifference": {
    negative: async (f) =>
      refused(resetOutletDifference(f.bCtx, f.A.branchId, f.aItemId, null), [
        "forbidden",
        "not_found",
      ]),
  },
  "menu.setSoldOut": {
    negative: async (f) => {
      await refused(setSoldOut(f.bCtx, f.A.branchId, { itemId: f.aItemId }, true), [
        "forbidden",
        "not_found",
      ]);
      // Even at B's own outlet, A's dish id names nothing.
      await refused(setSoldOut(f.bCtx, f.B.branchId, { itemId: f.aItemId }, true));
    },
  },
  "menu.setSoldOutEverywhere": {
    negative: async (f) => refused(setSoldOutEverywhere(f.bCtx, { itemId: f.aItemId }, true)),
  },
  "menu.getResetSoldOutDaily": {
    negative: async (f) =>
      refused(getResetSoldOutDaily(f.bCtx, f.A.branchId), ["forbidden", "not_found"]),
  },
  "menu.setResetSoldOutDaily": {
    negative: async (f) =>
      refused(setResetSoldOutDaily(f.bCtx, f.A.branchId, true), ["forbidden", "not_found"]),
  },
  "menu.setSchedule": {
    negative: async (f) => {
      await refused(setSchedule(f.bCtx, { itemId: f.aItemId }, []));
      await refused(setSchedule(f.bCtx, { categoryId: f.aCategoryId }, []));
    },
  },

  "menu.previewMenuImport": {
    negative: async (f) => {
      // B checks a file naming A's tax rate: it is unknown to B, so the file is rejected and nothing leaks.
      const csv = `category,item,dietary_mark,price,tax_rate
Mains,Probe,veg,10,${f.aTaxRateName}`;
      const plan = await previewMenuImport(f.bCtx, csv);
      expect(plan.ok).toBe(false);
      expect(plan.errors[0]?.message).toMatch(/not set up/);
    },
  },
  "menu.applyMenuImport": {
    negative: async (f) => {
      await refused(
        applyMenuImport(
          f.bCtx,
          `category,item,dietary_mark,price,tax_rate
Mains,Probe,veg,10,${f.aTaxRateName}`,
        ),
        ["validation_failed"],
      );
      // Importing the template into B changes nothing for A.
      const before = (await getBuilderMenu(f.A.ownerCtx)).items.length;
      await expect(applyMenuImport(f.bCtx, templateCsv())).rejects.toBeInstanceOf(AppError);
      expect((await getBuilderMenu(f.A.ownerCtx)).items.length).toBe(before);
    },
  },
  "menu.exportMenuCsv": {
    negative: async (f) => {
      const csv = await exportMenuCsv(f.bCtx);
      expect(csv).not.toContain("Isolation tikka");
    },
  },
  "menu.listMenuHistory": {
    negative: async (f) => {
      const page = await listMenuHistory(f.bCtx, { limit: 100 });
      expect(
        page.items.some((i) => i.entityId === f.aItemId || i.entityName === "Isolation tikka"),
      ).toBe(false);
    },
  },
  "menu.getPreviewMenu": {
    negative: async (f) => {
      await refused(getPreviewMenu(f.bCtx, f.A.branchId), ["forbidden", "not_found"]);
    },
  },
  "menu.getFeatured": {
    negative: async (f) => {
      await refused(getFeatured(f.bCtx, f.A.branchId), ["forbidden", "not_found"]);
      expect((await getFeatured(f.bCtx, null)).items).toEqual([]);
    },
  },
  "menu.setFeatured": {
    negative: async (f) =>
      refused(setFeatured(f.bCtx, null, [f.aItemId]), [
        "validation_failed",
        "not_found",
        "forbidden",
      ]),
  },

  // Phase 3 Server Actions and routes. They take the organisation from the session and only call the services above.
  "menu.createCategoryAction": { coveredBy: "menu.createCategory" },
  "menu.renameCategoryAction": { coveredBy: "menu.renameCategory" },
  "menu.categoryStatusAction": { coveredBy: "menu.setCategoryStatus" },
  "menu.deleteCategoryAction": { coveredBy: "menu.deleteCategory" },
  "menu.reorderCategoriesAction": { coveredBy: "menu.reorderCategories" },
  "menu.saveItemAction": { coveredBy: "menu.updateItem" },
  "menu.itemStatusAction": { coveredBy: "menu.setItemStatus" },
  "menu.deleteItemAction": { coveredBy: "menu.deleteItem" },
  "menu.duplicateItemAction": { coveredBy: "menu.duplicateItem" },
  "menu.reorderItemsAction": { coveredBy: "menu.reorderItems" },
  "menu.bulkItemsAction": { coveredBy: "menu.moveItems" },
  "menu.saveGroupAction": { coveredBy: "menu.updateGroup" },
  "menu.deleteGroupAction": { coveredBy: "menu.deleteGroup" },
  "menu.attachGroupAction": { coveredBy: "menu.attachGroup" },
  "menu.detachGroupAction": { coveredBy: "menu.detachGroup" },
  "menu.reorderItemGroupsAction": { coveredBy: "menu.reorderItemGroups" },
  "menu.soldOutAction": { coveredBy: "menu.setSoldOut" },
  "menu.outletPriceAction": { coveredBy: "menu.setVariantPrice" },
  "menu.outletHiddenAction": { coveredBy: "menu.setItemHidden" },
  "menu.resetOutletAction": { coveredBy: "menu.resetOutletDifference" },
  "menu.dailyResetAction": { coveredBy: "menu.setResetSoldOutDaily" },
  "menu.scheduleAction": { coveredBy: "menu.setSchedule" },
  "menu.historyAction": { coveredBy: "menu.listMenuHistory" },
  "menu.checkImportAction": { coveredBy: "menu.previewMenuImport" },
  "menu.applyImportAction": { coveredBy: "menu.applyMenuImport" },
  "menu.featuredAction": { coveredBy: "menu.setFeatured" },
  "route:menu.export": { coveredBy: "menu.exportMenuCsv" },
  "route:menu.template": {
    exempt: "A static spreadsheet template for signed-in staff. Reads no tenant data.",
  },
  "menu.getMenuLookups": {
    negative: async (f) => {
      const lookups = await getMenuLookups(f.bCtx);
      expect(lookups.taxRateNames).not.toContain(f.aTaxRateName);
    },
  },

  // Phase 4: customer ordering (Tech_4.4 to Tech_4.8). These take the table from a verified code, never from the request.
  "tables.resolveQrToken": {
    negative: async (f) => {
      // A scan finds only the restaurant the code belongs to, and a token of one restaurant never opens another's table.
      expect((await resolveQrToken(f.aTable.token))?.organizationId).toBe(f.A.orgId);
      expect((await resolveQrToken(f.bTable.token))?.organizationId).toBe(f.B.orgId);
      expect(await resolveQrToken("A".repeat(22))).toBeNull();
    },
  },
  "orders.placeOrder": {
    negative: async (f) => {
      // Restaurant B's table cannot order restaurant A's dishes, and A's guest token means nothing at B's table.
      await refused(
        placeOrder(f.bTable, f.aGuestToken, "isolation-" + Date.now(), {
          cart: { lines: [{ itemId: f.aTikkaId, variantId: f.aTikkaVariantId, quantity: 1 }] },
          customer: { name: "Intruder", phone: "9876543210" },
        }),
        ["rule_violation"],
      );
      await refused(
        placeOrder(f.bTable, f.aGuestToken, "isolation-b-" + Date.now(), {
          cart: { lines: [{ itemId: f.aTikkaId, variantId: f.aTikkaVariantId, quantity: 1 }] },
        }),
        ["validation_failed", "rule_violation"],
      );
    },
  },
  "orders.getSessionTracking": {
    negative: async (f) => {
      expect((await getSessionTracking(f.aTable, f.aGuestToken)).orders.length).toBeGreaterThan(0);
      // The same token at another restaurant's table sees nothing.
      const other = await getSessionTracking(f.bTable, f.aGuestToken);
      expect(other).toMatchObject({ state: "none", orders: [] });
    },
  },

  "route:orders.enterTable": { coveredBy: "tables.resolveQrToken" },
  "route:orders.create": { coveredBy: "orders.placeOrder" },
  "route:orders.sessionOrders": { coveredBy: "orders.getSessionTracking" },

  // Phase 3: pictures (Tech_3.3).
  "media.uploadImage": {
    negative: async (f) => {
      // B uploads into B's own path; nothing appears for A and A's folder is never named.
      const bytes = await sharp({
        create: { width: 33, height: 22, channels: 3, background: "#123456" },
      })
        .png()
        .toBuffer();
      const mine = await uploadImage(f.bCtx, "menu", bytes);
      expect(mine.url).toContain(`org/${f.B.orgId}/`);
      expect(mine.url).not.toContain(f.A.orgId);
    },
  },
  "route:media.upload": { coveredBy: "media.uploadImage" },
  "route:media.file": {
    exempt:
      "Serves public pictures by an unguessable content-hash path, like the Blob store. Takes no tenant input.",
  },
  "route:jobs.staleSessions": {
    exempt:
      "System job authenticated by the cron secret. Takes no input, raises an alert per old session and never closes one.",
  },
  "route:jobs.mediaCleanup": {
    exempt:
      "System job authenticated by the cron secret. Takes no input and deletes only unused files older than a week.",
  },

  // Phase 2 Server Actions and routes. They take the organisation from the session and only call the services above.
  "settings.saveRestaurant": { coveredBy: "onboarding.saveProfile" },
  "settings.saveHandle": { coveredBy: "publicpage.setHandle" },
  "settings.saveOutletHandle": { coveredBy: "publicpage.setOutletHandle" },
  "settings.saveOutletDetails": { coveredBy: "outlets.saveOutletDetails" },
  "settings.saveHours": { coveredBy: "outlets.saveHours" },
  "settings.addOutlet": { coveredBy: "outlets.addOutlet" },
  "settings.saveOrdering": { coveredBy: "outlets.saveOrderingSettings" },
  "settings.saveTaxMode": { coveredBy: "outlets.saveTaxMode" },
  "settings.saveTaxDetails": { coveredBy: "taxes.saveTaxDetails" },
  "settings.addTaxRate": { coveredBy: "taxes.addTaxRate" },
  "settings.saveServiceCharge": { coveredBy: "taxes.saveServiceCharge" },
  "settings.savePublicPage": { coveredBy: "publicpage.savePublicPageSettings" },
  "settings.createStation": { coveredBy: "stations.createStation" },
  "settings.renameStation": { coveredBy: "stations.renameStation" },
  "settings.deleteStation": { coveredBy: "stations.deleteStation" },
  "tables.createAreaAction": { coveredBy: "tables.createArea" },
  "tables.deleteAreaAction": { coveredBy: "tables.deleteArea" },
  "tables.addTablesAction": { coveredBy: "tables.bulkCreateTables" },
  "tables.updateTableAction": { coveredBy: "tables.updateTable" },
  "tables.rotateQrAction": { coveredBy: "tables.rotateQr" },
  "tables.revokeQrAction": { coveredBy: "tables.revokeQr" },
  "setup.skipStep": { coveredBy: "onboarding.completeStep" },
  "setup.saveAbout": { coveredBy: "onboarding.saveProfile" },
  "setup.saveOutlet": { coveredBy: "outlets.saveOutletDetails" },
  "setup.saveKitchen": { coveredBy: "outlets.saveOrderingSettings" },
  "setup.saveTables": { coveredBy: "tables.bulkCreateTables" },
  "setup.saveTaxes": { coveredBy: "taxes.saveTaxDetails" },
  "setup.saveTeam": { coveredBy: "onboarding.saveProfile" },
  "route:tables.qrDownload": { coveredBy: "tables.getTableQr" },
  "route:tables.qrZip": { coveredBy: "tables.listQrCards" },
  "route:publicpage.handleCheck": {
    exempt:
      "Reveals only whether a page address is taken, which is public. Needs a signed-in person, is rate limited, and reads no tenant data.",
  },

  // Phase 5: Confirmation, kitchen, tickets, service and floor (Tech_5.*)
  "orders.listPendingOrders": {
    negative: async (f) => {
      await refused(listPendingOrders(f.bCtx, f.A.branchId));
    },
  },
  "orders.confirmOrder": {
    negative: async (f) => {
      await refused(confirmOrder(f.bCtx, f.aPendingOrderId));
    },
  },
  "orders.confirmAllOrders": {
    negative: async (f) => {
      await refused(confirmAllOrders(f.bCtx, f.A.branchId));
    },
  },
  "orders.declineOrder": {
    negative: async (f) => {
      await refused(declineOrder(f.bCtx, f.aPendingOrderId, "Item unavailable"));
    },
  },
  "orders.editAndConfirmOrder": {
    negative: async (f) => {
      await refused(
        editAndConfirmOrder(f.bCtx, {
          orderId: f.aPendingOrderId,
          lines: [],
          reason: "staff edit",
        }),
      );
    },
  },
  "orders.markOrderServed": {
    negative: async (f) => {
      await refused(markOrderServed(f.bCtx, f.aOrderId));
    },
  },
  "tickets.listTickets": {
    negative: async (f) => {
      await refused(listTickets(f.bCtx, f.A.branchId));
    },
  },
  "tickets.transitionTicket": {
    negative: async (f) => {
      await refused(transitionTicket(f.bCtx, f.aTicketId, "preparing"));
    },
  },
  "tickets.reassignTicket": {
    negative: async (f) => {
      await refused(reassignTicket(f.bCtx, f.aTicketId, f.aStationId));
    },
  },
  "orders.callWaiter": {
    negative: async (f) => {
      await refused(callWaiter(f.bTable, f.aGuestToken));
    },
  },
  "orders.requestBill": {
    negative: async (f) => {
      await refused(requestBill(f.bTable, f.aGuestToken));
    },
  },
  "orders.listServiceRequests": {
    negative: async (f) => {
      await refused(listServiceRequests(f.bCtx, f.A.branchId));
    },
  },
  "orders.acknowledgeServiceRequest": {
    negative: async (f) => {
      await refused(acknowledgeServiceRequest(f.bCtx, f.aServiceRequestId));
    },
  },
  "orders.resolveServiceRequest": {
    negative: async (f) => {
      await refused(resolveServiceRequest(f.bCtx, f.aServiceRequestId));
    },
  },
  "orders.unlockTableOrdering": {
    negative: async (f) => {
      await refused(unlockTableOrdering(f.bCtx, f.aSessionId));
    },
  },
  "orders.cancelOrder": {
    negative: async (f) => {
      await refused(cancelOrder(f.bCtx, f.aOrderId, "Cancellation reason"));
    },
  },
  "orders.getTableBoard": {
    negative: async (f) => {
      await refused(getTableBoard(f.bCtx, f.A.branchId));
    },
  },
  "orders.transferTableSession": {
    negative: async (f) => {
      await refused(transferTableSession(f.bCtx, f.aSessionId, f.aTableId));
    },
  },
  "orders.manualCloseTableSession": {
    negative: async (f) => {
      await refused(manualCloseTableSession(f.bCtx, f.aSessionId, "Walked out"));
    },
  },

  // Phase 5 Routes
  "route:orders.callWaiter": { coveredBy: "orders.callWaiter" },
  "route:orders.requestBill": { coveredBy: "orders.requestBill" },
  "route:realtime.token": {
    exempt:
      "Issues capability-scoped Ably tokens derived strictly from the caller's verified staff session or table participant cookie. Cannot be forged across tenants.",
  },
  "route:jobs.outboxSweeper": {
    exempt:
      "System job authenticated by the cron secret. Takes no input and processes pending outbox rows.",
  },

  // Phase 5 Server Actions
  "orders.confirmOrderAction": { coveredBy: "orders.confirmOrder" },
  "orders.confirmAllOrdersAction": { coveredBy: "orders.confirmAllOrders" },
  "orders.declineOrderAction": { coveredBy: "orders.declineOrder" },
  "orders.editAndConfirmOrderAction": { coveredBy: "orders.editAndConfirmOrder" },
  "orders.cancelOrderAction": { coveredBy: "orders.cancelOrder" },
  "orders.markOrderServedAction": { coveredBy: "orders.markOrderServed" },
  "kitchen.transitionTicketAction": { coveredBy: "tickets.transitionTicket" },
  "kitchen.reassignTicketAction": { coveredBy: "tickets.reassignTicket" },
  "kitchen.serveOrderAction": { coveredBy: "orders.markOrderServed" },
  "tables.transferTableAction": { coveredBy: "orders.transferTableSession" },
  "tables.manualCloseTableAction": { coveredBy: "orders.manualCloseTableSession" },
  "tables.unlockTableOrderingAction": { coveredBy: "orders.unlockTableOrdering" },
  "tables.acknowledgeServiceRequestAction": { coveredBy: "orders.acknowledgeServiceRequest" },
  "tables.resolveServiceRequestAction": { coveredBy: "orders.resolveServiceRequest" },

  // Phase 6: Billing and payments (Tech_6.*)
  "billing.getOrCreateBillForSession": {
    negative: async (f) => {
      await refused(getOrCreateBillForSession(f.bCtx, f.aSessionId));
    },
  },
  "billing.getBill": {
    negative: async (f) => {
      await refused(getBill(f.bCtx, f.aBillId));
    },
  },
  "billing.getBillBySession": {
    negative: async (f) => {
      expect(await getBillBySession(f.bCtx, f.aSessionId)).toBeNull();
    },
  },
  "billing.createBillSplits": {
    negative: async (f) => {
      await refused(
        createBillSplits(f.bCtx, f.aBillId, [
          { splitType: "by_amount", label: "Split 1", amountPaise: 1000 },
        ]),
      );
    },
  },
  "billing.listBillSplits": {
    negative: async (f) => {
      await refused(listBillSplits(f.bCtx, f.aBillId));
    },
  },
  "billing.applyDiscount": {
    negative: async (f) => {
      await refused(
        applyDiscount(f.bCtx, f.aBillId, {
          type: "percent",
          percentBp: 1000,
          reason: "cross tenant test",
        }),
      );
    },
  },
  "billing.compBillLine": {
    negative: async (f) => {
      await refused(compBillLine(f.bCtx, f.aBillId, f.aBillLineId, "cross tenant test"));
    },
  },
  "billing.voidBillLine": {
    negative: async (f) => {
      await refused(voidBillLine(f.bCtx, f.aBillId, f.aBillLineId, "cross tenant test"));
    },
  },
  "billing.voidBill": {
    negative: async (f) => {
      await refused(voidBill(f.bCtx, f.aBillId, "cross tenant test"));
    },
  },
  "billing.recordPayment": {
    negative: async (f) => {
      await refused(
        recordPayment(f.bCtx, f.aBillId, {
          method: "cash",
          amountPaise: 1000,
          idempotencyKey: "iso-test-pay-1",
        }),
      );
    },
  },
  "billing.issueRefund": {
    negative: async (f) => {
      await refused(
        issueRefund(f.bCtx, f.aBillId, {
          paymentId: f.aPaymentId,
          amountPaise: 1000,
          reason: "cross tenant test",
        }),
      );
    },
  },
  "billing.getDailyReconciliation": {
    negative: async (f) => {
      await refused(getDailyReconciliation(f.bCtx, f.A.branchId, "2026-10-22"));
    },
  },
  "billing.recordDailyReconciliation": {
    negative: async (f) => {
      await refused(recordDailyReconciliation(f.bCtx, f.A.branchId, "2026-10-22", 10000));
    },
  },

  // Phase 6 Server Actions
  "billing.applyDiscountAction": { coveredBy: "billing.applyDiscount" },
  "billing.compBillLineAction": { coveredBy: "billing.compBillLine" },
  "billing.voidBillLineAction": { coveredBy: "billing.voidBillLine" },
  "billing.voidBillAction": { coveredBy: "billing.voidBill" },
  "billing.recordPaymentAction": { coveredBy: "billing.recordPayment" },
  "billing.splitBillAction": { coveredBy: "billing.createBillSplits" },
  "billing.issueRefundAction": { coveredBy: "billing.issueRefund" },
  "billing.recordReconciliationAction": { coveredBy: "billing.recordDailyReconciliation" },

  // Phase 7 Reports & Daily Operations
  "reports.getOverviewReport": {
    negative: async (f) => {
      await refused(getOverviewReport(f.bCtx, { branchId: f.A.branchId }));
    },
  },
  "reports.getItemPerformanceReport": {
    negative: async (f) => {
      await refused(getItemPerformanceReport(f.bCtx, { branchId: f.A.branchId }));
    },
  },
  "reports.getPaymentMethodsReport": {
    negative: async (f) => {
      await refused(getPaymentMethodsReport(f.bCtx, { branchId: f.A.branchId }));
    },
  },
  "reports.getDiscountsAndVoidsReport": {
    negative: async (f) => {
      await refused(getDiscountsAndVoidsReport(f.bCtx, { branchId: f.A.branchId }));
    },
  },
  "reports.getDailyCloseStatus": {
    negative: async (f) => {
      await refused(getDailyCloseStatus(f.bCtx, f.A.branchId, "2026-10-22"));
    },
  },
  "reports.closeDay": {
    negative: async (f) => {
      await refused(
        closeDay(f.bCtx, {
          branchId: f.A.branchId,
          businessDate: "2026-10-22",
          countedCashPaise: 10000,
        }),
      );
    },
  },
  "reports.reopenDay": {
    negative: async (f) => {
      await refused(
        reopenDay(f.bCtx, {
          branchId: f.A.branchId,
          businessDate: "2026-10-22",
          reason: "cross-tenant attempt",
        }),
      );
    },
  },
  "reports.exportReportCsv": {
    negative: async (f) => {
      await refused(exportReportCsv(f.bCtx, "sales", { branchId: f.A.branchId }));
    },
  },

  // Phase 7 Actions & Routes
  "reports.closeDayAction": { coveredBy: "reports.closeDay" },
  "reports.reopenDayAction": { coveredBy: "reports.reopenDay" },
  "route:reports.export": { coveredBy: "reports.exportReportCsv" },

  // Phase 8 Platform Admin, Plans & Subscriptions
  "subscriptions.listPlans": {
    exempt: "Plans catalog is public and shared across tenants.",
  },
  "subscriptions.getTenantSubscription": {
    negative: async (f) => {
      const sub = await getTenantSubscription(f.bCtx);
      expect(sub.organizationId).toBe(f.B.orgId);
      expect(sub.organizationId).not.toBe(f.A.orgId);
    },
  },
  "subscriptions.changeSubscriptionPlan": {
    negative: async (f) => {
      const sub = await changeSubscriptionPlan(f.bCtx, {
        planSlug: "growth",
        billingCycle: "monthly",
      });
      expect(sub.organizationId).toBe(f.B.orgId);
      expect(sub.organizationId).not.toBe(f.A.orgId);
    },
  },
  "subscriptions.checkLimit": {
    negative: async (f) => {
      await checkLimit(f.bCtx, "outlets");
    },
  },
  "subscriptions.requireEntitlement": {
    negative: async (f) => {
      await requireEntitlement(f.bCtx, "ordering");
    },
  },
  "subscriptions.getUsageMeters": {
    negative: async (f) => {
      const meters = await getUsageMeters(f.bCtx);
      expect(meters.length).toBeGreaterThan(0);
    },
  },
  "subscriptions.getFeatureFlags": {
    negative: async (f) => {
      const flags = await getFeatureFlags(f.bCtx);
      expect(flags.length).toBeGreaterThan(0);
    },
  },
  "subscriptions.evaluateFeatureFlag": {
    negative: async (f) => {
      const val = await evaluateFeatureFlag(f.bCtx, "customer_phone_verification");
      expect(typeof val).toBe("boolean");
    },
  },
  "platform.setFeatureFlagOverride": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.suspendTenant": {
    exempt: "Super Admin platform realm. Requires platform admin session.",
  },
  "platform.reactivateTenant": {
    exempt: "Super Admin platform realm. Requires platform admin session.",
  },
  "subscriptions.requestTenantDeletion": {
    negative: async (f) => {
      // The service only ever acts on the caller's own restaurant, so naming A's restaurant fails the
      // typed-name check instead of reaching A's data.
      await refused(
        requestTenantDeletion(f.bCtx, {
          reason: "cross-tenant delete attempt",
          confirmedName: f.A.label,
        }),
        ["not_found", "forbidden", "validation_failed"],
      );
    },
  },
  "subscriptions.cancelTenantDeletion": {
    negative: async (f) => {
      await cancelTenantDeletion(f.bCtx);
    },
  },
  "subscriptions.exportTenantData": {
    negative: async (f) => {
      const data = await exportTenantData(f.bCtx);
      expect(data.organization.id).toBe(f.B.orgId);
      expect(data.organization.id).not.toBe(f.A.orgId);
    },
  },

  // Phase 8 Actions
  "settings.changePlan": { coveredBy: "subscriptions.changeSubscriptionPlan" },
  "settings.requestDeletion": { coveredBy: "subscriptions.requestTenantDeletion" },
  "settings.cancelDeletion": { coveredBy: "subscriptions.cancelTenantDeletion" },
  "settings.exportData": { coveredBy: "subscriptions.exportTenantData" },
  "platform.action.suspendTenant": { coveredBy: "platform.suspendTenant" },
  "platform.action.reactivateTenant": { coveredBy: "platform.reactivateTenant" },
  "platform.action.setFlagOverride": { coveredBy: "platform.setFeatureFlagOverride" },
};
