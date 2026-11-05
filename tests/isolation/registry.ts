import { randomUUID } from "node:crypto";
import { forSystem } from "@/lib/db/scope";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { createDashboard, deleteDashboard, getDashboard, listDashboards, updateDashboard } from "@/modules/dashboards";
import {
  adjustStock,
  createIngredient,
  getBackOfficeSettings,
  getRecipe,
  getStockValuation,
  listIngredients,
  listMovements,
  receiveStock,
  saveBackOfficeSettings,
  saveRecipe,
  transferStock,
  updateIngredient,
  wasteStock,
} from "@/modules/inventory";
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  createSupplier,
  getPurchaseOrder,
  listPurchaseOrders,
  listSupplierInvoices,
  listSuppliers,
  markSupplierInvoicePaid,
  receivePurchaseOrder,
  recordSupplierInvoice,
  sendPurchaseOrder,
  updateSupplier,
} from "@/modules/purchasing";
import {
  createExpense,
  createExpenseCategory,
  decideExpense,
  getExpenseReceipt,
  getExpenseSummary,
  listExpenseCategories,
  listExpenses,
  markExpensePaid,
  uploadReceipt,
} from "@/modules/expenses";
import {
  adjustLoyaltyPoints,
  applyCouponToBill,
  createCoupon,
  createCustomer,
  exportCustomers,
  getCustomer,
  getFeedbackSummary,
  getLoyaltyRules,
  getRetentionSummary,
  linkBillToCustomer,
  listCoupons,
  releaseCouponForVoidedBill,
  listCustomers,
  listMarketingAudience,
  redeemLoyaltyPoints,
  revealCustomerPhone,
  saveLoyaltyRules,
  setCouponActive,
  forgetRecognisedGuest,
  getRecognisedGuest,
  setCustomerConsent,
  submitFeedback,
  updateCustomer,
} from "@/modules/crm";
import { listTranslatable, saveCategoryTranslation, saveItemTranslation } from "@/modules/translations";
import {
  createPayLink,
  getOnlinePaymentSetup,
  getPayPage,
  listOnlineAttempts,
  startOnlinePayment,
} from "@/modules/billing";
import {
  acceptInvitation,
  acceptInvitationWithNewAccount,
  claimPendingInvitations,
  assignPermissionSet,
  createPermissionSet,
  createSetFromTemplate,
  deactivateMember,
  deletePermissionSet,
  getPermissionSet,
  inviteTeamMember,
  listPermissionSets,
  listTeam,
  assignWaiterToTable,
  listAssignmentsForBranch,
  listWaiterCandidates,
  previewInvitation,
  reactivateMember,
  removeAssignment,
  revokeInvitation,
  setMemberKind,
  unassignWaiterFromTable,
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
  getOutletOpenStates,
  getOutletSettings,
  getOpenNowState,
  getOrderConfirmationMode,
  listOutlets,
  removeSpecialHours,
  saveHours,
  saveOrderingSettings,
  saveOutletDetails,
  saveSpecialHours,
  saveTaxMode,
  setOpenNow,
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
  bulkCreateTableGroups,
  bulkCreateTables,
  createArea,
  createCounterQr,
  createTable,
  deleteArea,
  getCounterQr,
  getTableQr,
  listAreas,
  listQrCards,
  listTables,
  renameArea,
  revokeQr,
  markTableCleaned,
  rotateQr,
  updateTable,
} from "@/modules/tables";
import {
  addWaitlistEntry,
  createReservation,
  listReservations,
  listReservedTables,
  listWaitlist,
  markWaitlistLeft,
  seatReservation,
  seatWaitlistEntry,
  setReservationStatus,
  updateReservation,
} from "@/modules/reservations";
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
import { extractMenuPage } from "@/modules/menu-extract";
import {
  acknowledgeServiceRequest,
  callWaiter,
  cancelOrder,
  confirmAllOrders,
  confirmOrder,
  declineOrder,
  editAndConfirmOrder,
  getCounterBoard,
  getSessionTracking,
  getTableBoard,
  listBranchOrders,
  listOrderableTables,
  listPendingOrders,
  listServiceRequests,
  listTickets,
  loadStaffOrderMenu,
  manualCloseTableSession,
  markCounterOrderCollected,
  markCounterOrderReady,
  markOrderServed,
  flagCannotMake,
  flagTicketDelay,
  listOpenKitchenFlags,
  placeOrder,
  placeStaffOrder,
  reassignTicket,
  recallTicket,
  requestBill,
  resolveServiceRequest,
  resolveTicketFlag,
  transferTableSession,
  transitionTicket,
  unlockTableOrdering,
  type TableContext,
} from "@/modules/orders";
import {
  applyDiscount,
  compBillLine,
  getBill,
  getBillBySession,
  getDailyReconciliation,
  getOrCreateBillForSession,
  issueRefund,
  previewSessionBill,
  recordDailyReconciliation,
  recordPayment,
  voidBill,
  voidBillLine,
} from "@/modules/billing";
import {
  closeDay,
  exportReportCsv,
  getBusinessInsights,
  getBusinessView,
  getDailyCloseStatus,
  getDiscountsAndVoidsReport,
  getUnpaidClosuresReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  reopenDay,
} from "@/modules/reports";
import {
  cancelTenantDeletion,
  cancelAutopay,
  createCheckout,
  evaluateFeatureFlag,
  getAutopayCheckoutSession,
  getCheckoutSession,
  startAutopay,
  subscriptionAutopay,
  syncAutopay,
  exportTenantData,
  getBillingOverview,
  getFeatureFlags,
  getMyInvoice,
  getSubscriptionBanner,
  listEnabledAddons,
  listMyInvoices,
  quoteCheckout,
  requestTenantDeletion,
  requireEntitlement,
  setAddonRenewal,
  simulateProviderOutcome,
} from "@/modules/subscriptions";
import {
  clearStaffPin,
  listPinStatus,
  listSwitchableStaff,
  setStaffPin,
  verifyStaffPin,
} from "@/modules/access";
import { enqueueExport, getExportDownload, listExports } from "@/modules/exports";
import { signValue } from "@/lib/signed";
import { serverEnv } from "@/lib/env";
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
  /** Issue #81: a booking and a waitlist entry that belong to tenant A. */
  aReservationId: string;
  aWaitlistId: string;
  /** Phase 6: billing & payments */
  aBillId: string;
  aBillLineId: string;
  aPaymentId: string;
  /** Phase 7 to 9 completions: rows that belong to tenant A. */
  aInvoiceId: string;
  aExportId: string;
  /** Phase 9: rows that belong to tenant A. */
  aIngredientId: string;
  aSupplierId: string;
  aPoId: string;
  aSupplierInvoiceId: string;
  aExpenseCategoryId: string;
  aExpenseId: string;
  aCustomerId: string;
  aCouponId: string;
  /** A customer's Google account that staff at restaurant A have linked to a guest of A (issue #76). */
  aLinkedAccountId: string;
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
  "access.assignWaiterToTable": {
    negative: async (f) => refused(assignWaiterToTable(f.bCtx, f.aTableId, f.A.cashier.id)),
  },
  "access.unassignWaiterFromTable": {
    negative: async (f) => refused(unassignWaiterFromTable(f.bCtx, f.aTableId)),
  },
  "access.listAssignmentsForBranch": {
    negative: async (f) => refused(listAssignmentsForBranch(f.bCtx, f.A.branchId)),
  },
  "access.listWaiterCandidates": {
    negative: async (f) => refused(listWaiterCandidates(f.bCtx, f.A.branchId)),
  },
  "tables.setTableWaiterAction": { coveredBy: "access.assignWaiterToTable" },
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
  "access.claimPendingInvitations": {
    // Another restaurant's invitation is addressed to someone else, so signing in as B's owner joins nothing and leaves it unused.
    negative: async (f) => {
      const joined = await claimPendingInvitations(f.B.owner);
      expect(joined.organizationIds).toEqual([]);
      await refused(acceptInvitation(f.aInvitation.token, f.B.owner.id), ["forbidden"]);
    },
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
  "tables.bulkCreateTableGroups": {
    negative: async (f) => refused(bulkCreateTableGroups(f.bCtx, f.A.branchId, { groups: [{ count: 2, seats: 4 }, { count: 1, seats: 6 }] })),
  },
  "tables.updateTable": {
    negative: async (f) => refused(updateTable(f.bCtx, f.aTableId, { label: "hijack" })),
  },
  "tables.getTableQr": { negative: async (f) => refused(getTableQr(f.bCtx, f.aTableId)) },
  // The Counter QR (counter-service.md): B cannot make or read A's counter code.
  "tables.createCounterQr": { negative: async (f) => refused(createCounterQr(f.bCtx, f.A.branchId)) },
  "tables.getCounterQr": { negative: async (f) => refused(getCounterQr(f.bCtx, f.A.branchId)) },
  "tables.listQrCards": { negative: async (f) => refused(listQrCards(f.bCtx, f.A.branchId)) },
  "tables.rotateQr": { negative: async (f) => refused(rotateQr(f.bCtx, f.aTableId)) },
  "tables.revokeQr": { negative: async (f) => refused(revokeQr(f.bCtx, f.aTableId)) },
  "tables.markTableCleaned": { negative: async (f) => refused(markTableCleaned(f.bCtx, f.aTableId)) },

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
  "outlets.getOutletOpenStates": {
    negative: async (f) => {
      // Another restaurant's outlets are left out, not reported as closed.
      expect(await getOutletOpenStates(f.bCtx, [f.A.branchId, f.A.secondBranchId])).toEqual({});
    },
  },
  "outlets.getOrderConfirmationMode": {
    negative: async (f) => refused(getOrderConfirmationMode(f.bCtx, f.A.branchId)),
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
  "outlets.getOpenNowState": {
    negative: async (f) => refused(getOpenNowState(f.bCtx, f.A.branchId)),
  },
  "outlets.saveSpecialHours": {
    negative: async (f) =>
      refused(saveSpecialHours(f.bCtx, f.A.branchId, { date: "2099-01-01", closed: true })),
  },
  "outlets.removeSpecialHours": {
    negative: async (f) => refused(removeSpecialHours(f.bCtx, f.A.branchId, "2099-01-01")),
  },
  "outlets.setOpenNow": {
    negative: async (f) => refused(setOpenNow(f.bCtx, f.A.branchId, true)),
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
  "dashboards.saveDashboardAction": { coveredBy: "dashboards.createDashboard" },
  "dashboards.deleteDashboardAction": { coveredBy: "dashboards.deleteDashboard" },
  "staff.setView": {
    exempt:
      "Stores a convenience cookie only. The mode is checked against the permissions the person holds on every use.",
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
  "auth.google": {
    exempt:
      "Starts a Google sign-in for one person. Touches no tenant data. Covered by tests/integration/identity.test.ts.",
  },
  "auth.resendVerification": { exempt: "Authentication of one person. Touches no tenant data." },
  "auth.forgotPassword": { exempt: "Authentication of one person. Touches no tenant data." },
  "auth.resetPassword": { exempt: "Authentication of one person. Touches no tenant data." },
  "auth.signOut": { exempt: "Ends the caller's own session." },
  "auth.signOutNow": { exempt: "Ends the caller's own session." },
  "route:auth.emailLinks": {
    exempt:
      "Opens the single-use confirmation and reset links from an email, and receives the browser coming back from Google. Touches no tenant data.",
  },
  "platform.signInPassword": {
    exempt:
      "Super Admin realm, separate credentials and cookie. Covered by tests/integration/platform.test.ts.",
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
  "route:expenses.uploadReceipt": { coveredBy: "expenses.uploadReceipt" },
  "route:expenses.receipt": { coveredBy: "expenses.getExpenseReceipt" },

  // Menu from photos or a PDF (Tech_3.5.4). The service reads no restaurant data; what it guards is who may use it.
  "menu.extractMenuPage": {
    negative: async (f) => {
      // Someone in restaurant B with no menu access is refused before any picture is looked at or any key is read.
      const nobody = { ...f.bCtx, kind: "staff" as const, isOwner: false, assignments: [] };
      await refused(extractMenuPage(nobody, Buffer.from("not a picture")), ["forbidden"]);
    },
  },
  "route:menu.extract": { coveredBy: "menu.extractMenuPage" },
  "route:media.file": {
    exempt:
      "Serves public pictures by an unguessable content-hash path, like the Blob store. Takes no tenant input.",
  },
  "route:jobs.staleSessions": {
    exempt:
      "System job authenticated by the cron secret. Takes no input, raises an alert per old session and never closes one.",
  },
  "route:jobs.orderTimeouts": {
    exempt:
      "System job authenticated by the cron secret. Takes no input and only declines orders still waiting for confirmation past twice their alert time.",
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
  "settings.saveSpecialHours": { coveredBy: "outlets.saveSpecialHours" },
  "settings.removeSpecialHours": { coveredBy: "outlets.removeSpecialHours" },
  "settings.setOpenNow": { coveredBy: "outlets.setOpenNow" },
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
  "tables.markTableCleanedAction": { coveredBy: "tables.markTableCleaned" },
  "reservations.listReservations": { negative: async (f) => refused(listReservations(f.bCtx, f.A.branchId)) },
  "reservations.listReservedTables": { negative: async (f) => refused(listReservedTables(f.bCtx, f.A.branchId)) },
  "reservations.listWaitlist": { negative: async (f) => refused(listWaitlist(f.bCtx, f.A.branchId)) },
  "reservations.createReservation": {
    negative: async (f) => refused(createReservation(f.bCtx, f.A.branchId, { guestName: "Hijack Guest", phone: "9876543210", partySize: 2, date: "2099-01-01", time: "19:00" })),
  },
  "reservations.updateReservation": {
    negative: async (f) => refused(updateReservation(f.bCtx, f.aReservationId, { guestName: "Hijack Guest", phone: "9876543210", partySize: 2, date: "2099-01-01", time: "19:00" })),
  },
  "reservations.setReservationStatus": {
    negative: async (f) => refused(setReservationStatus(f.bCtx, f.aReservationId, "cancelled")),
  },
  "reservations.seatReservation": {
    negative: async (f) => refused(seatReservation(f.bCtx, f.aReservationId, f.aTableId)),
  },
  "reservations.addWaitlistEntry": {
    negative: async (f) =>
      refused(addWaitlistEntry(f.bCtx, f.A.branchId, { guestName: "Hijack Guest", phone: "9876543210", partySize: 2 })),
  },
  "reservations.seatWaitlistEntry": {
    negative: async (f) => refused(seatWaitlistEntry(f.bCtx, f.aWaitlistId, f.aTableId)),
  },
  "reservations.markWaitlistLeft": { negative: async (f) => refused(markWaitlistLeft(f.bCtx, f.aWaitlistId)) },
  "reservations.createReservationAction": { coveredBy: "reservations.createReservation" },
  "reservations.updateReservationAction": { coveredBy: "reservations.updateReservation" },
  "reservations.setReservationStatusAction": { coveredBy: "reservations.setReservationStatus" },
  "reservations.seatReservationAction": { coveredBy: "reservations.seatReservation" },
  "reservations.addWaitlistEntryAction": { coveredBy: "reservations.addWaitlistEntry" },
  "reservations.seatWaitlistEntryAction": { coveredBy: "reservations.seatWaitlistEntry" },
  "reservations.markWaitlistLeftAction": { coveredBy: "reservations.markWaitlistLeft" },
  "setup.skipStep": { coveredBy: "onboarding.completeStep" },
  "setup.saveAbout": { coveredBy: "onboarding.saveProfile" },
  "setup.saveOutlet": { coveredBy: "outlets.saveOutletDetails" },
  "setup.saveKitchen": { coveredBy: "outlets.saveOrderingSettings" },
  "setup.saveTables": { coveredBy: "tables.bulkCreateTableGroups" },
  "setup.saveTaxes": { coveredBy: "taxes.saveTaxDetails" },
  "setup.saveMenu": { coveredBy: "onboarding.completeStep" },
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
  "orders.listBranchOrders": {
    negative: async (f) => {
      await refused(listBranchOrders(f.bCtx, f.A.branchId));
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
  // The counter board (counter-service.md): B cannot see A's counter or move A's orders.
  "orders.getCounterBoard": { negative: async (f) => refused(getCounterBoard(f.bCtx, f.A.branchId)) },
  "orders.markCounterOrderReady": { negative: async (f) => refused(markCounterOrderReady(f.bCtx, f.aOrderId)) },
  "orders.markCounterOrderCollected": {
    negative: async (f) => refused(markCounterOrderCollected(f.bCtx, f.aOrderId)),
  },
  "counter.markReadyAction": { coveredBy: "orders.markCounterOrderReady" },
  "counter.markCollectedAction": { coveredBy: "orders.markCounterOrderCollected" },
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
  // The kitchen's recall, delay and cannot-make flags (issue #79).
  "tickets.recallTicket": {
    negative: async (f) => {
      await refused(recallTicket(f.bCtx, f.aTicketId, "Needs re-making"));
    },
  },
  "tickets.flagTicketDelay": {
    negative: async (f) => {
      await refused(flagTicketDelay(f.bCtx, f.aTicketId, { reason: "Oven or stove is full" }));
    },
  },
  "tickets.flagCannotMake": {
    negative: async (f) => {
      await refused(flagCannotMake(f.bCtx, f.aTicketId, { ticketItemId: randomUUID(), reason: "Equipment problem" }));
    },
  },
  "tickets.resolveTicketFlag": {
    negative: async (f) => {
      await refused(resolveTicketFlag(f.bCtx, randomUUID()));
    },
  },
  "tickets.listOpenKitchenFlags": {
    negative: async (f) => {
      await refused(listOpenKitchenFlags(f.bCtx, f.A.branchId));
    },
  },
  "kitchen.recallTicketAction": { coveredBy: "tickets.recallTicket" },
  "kitchen.flagTicketDelayAction": { coveredBy: "tickets.flagTicketDelay" },
  "kitchen.flagCannotMakeAction": { coveredBy: "tickets.flagCannotMake" },
  "kitchen.resolveTicketFlagAction": { coveredBy: "tickets.resolveTicketFlag" },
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
  // Staff placing orders for guests (New order screen)
  "orders.placeStaffOrder": {
    negative: async (f) => {
      const cart = { lines: [{ itemId: f.aTikkaId, variantId: f.aTikkaVariantId, quantity: 1 }] };
      // B cannot place a takeaway order at A's outlet...
      await refused(
        placeStaffOrder(f.bCtx, "isolation-staff-a-" + Date.now(), {
          branchId: f.A.branchId,
          serviceType: "takeaway",
          cart,
        }),
      );
      // ...nor order for A's table from B's own outlet, nor sell A's dishes at B's outlet.
      await refused(
        placeStaffOrder(f.bCtx, "isolation-staff-b-" + Date.now(), {
          branchId: f.B.branchId,
          serviceType: "dine_in",
          tableId: f.aTableId,
          cart,
        }),
      );
      await refused(
        placeStaffOrder(f.bCtx, "isolation-staff-c-" + Date.now(), {
          branchId: f.B.branchId,
          serviceType: "walk_up",
          cart,
        }),
        ["rule_violation"],
      );
    },
  },
  "orders.listOrderableTables": {
    negative: async (f) => {
      await refused(listOrderableTables(f.bCtx, f.A.branchId));
    },
  },
  "orders.loadStaffOrderMenu": {
    negative: async (f) => {
      await refused(loadStaffOrderMenu(f.bCtx, f.A.branchId));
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
  "orders.placeStaffOrderAction": { coveredBy: "orders.placeStaffOrder" },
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
  "billing.previewSessionBill": {
    negative: async (f) => {
      await refused(previewSessionBill(f.bCtx, f.aSessionId));
    },
  },
  "billing.openBillAction": { coveredBy: "billing.getOrCreateBillForSession" },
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
  "billing.issueRefundAction": { coveredBy: "billing.issueRefund" },
  "billing.recordReconciliationAction": { coveredBy: "billing.recordDailyReconciliation" },

  // Phase 7 Reports & Daily Operations
  "reports.getOverviewReport": {
    negative: async (f) => {
      await refused(getOverviewReport(f.bCtx, { branchId: f.A.branchId }));
    },
  },
  "dashboards.listDashboards": {
    negative: async (f) => {
      const made = await createDashboard(f.A.ownerCtx, { name: "Iso list", visibility: "shared", widgets: [] });
      expect((await listDashboards(f.bCtx)).some((d) => d.id === made.id)).toBe(false);
    },
  },
  "dashboards.getDashboard": {
    negative: async (f) => {
      const made = await createDashboard(f.A.ownerCtx, { name: "Iso get", visibility: "shared", widgets: [] });
      await refused(getDashboard(f.bCtx, made.id));
    },
  },
  "dashboards.createDashboard": {
    negative: async (f) => {
      const before = (await listDashboards(f.A.ownerCtx)).length;
      await createDashboard(f.bCtx, { name: "Iso create", visibility: "shared", widgets: [] });
      expect((await listDashboards(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "dashboards.updateDashboard": {
    negative: async (f) => {
      const made = await createDashboard(f.A.ownerCtx, { name: "Iso update", visibility: "shared", widgets: [] });
      await refused(updateDashboard(f.bCtx, made.id, { name: "Hijacked", visibility: "shared", widgets: [] }));
      expect((await getDashboard(f.A.ownerCtx, made.id)).name).toBe("Iso update");
    },
  },
  "dashboards.deleteDashboard": {
    negative: async (f) => {
      const made = await createDashboard(f.A.ownerCtx, { name: "Iso delete", visibility: "shared", widgets: [] });
      await refused(deleteDashboard(f.bCtx, made.id));
      expect((await getDashboard(f.A.ownerCtx, made.id)).id).toBe(made.id);
    },
  },
  "reports.getBusinessInsights": {
    negative: async (f) => {
      const view = await getBusinessInsights(f.bCtx);
      const mine = new Set([f.A.branchId, f.A.secondBranchId]);
      expect(view.outlets.some((o) => mine.has(o.branchId))).toBe(false);
      expect(view.available.some((o) => mine.has(o.branchId))).toBe(false);
      expect(view.live.some((o) => mine.has(o.branchId))).toBe(false);
      expect(view.exceptions.some((e) => mine.has(e.branchId))).toBe(false);
      // Naming another restaurant's outlet by id shows nothing of it.
      const asked = await getBusinessInsights(f.bCtx, { branchIds: [f.A.branchId] });
      expect(asked.outlets.some((o) => o.branchId === f.A.branchId)).toBe(false);
    },
  },
  "reports.getBusinessView": {
    negative: async (f) => {
      const view = await getBusinessView(f.bCtx);
      expect(view.outlets.some((o) => o.branchId === f.A.branchId || o.branchId === f.A.secondBranchId)).toBe(false);
      expect(view.exceptions.some((e) => e.branchId === f.A.branchId)).toBe(false);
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
  "reports.getUnpaidClosuresReport": {
    negative: async (f) => {
      await refused(getUnpaidClosuresReport(f.bCtx, { branchId: f.A.branchId }));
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
  "subscriptions.requireEntitlement": {
    negative: async (f) => {
      // The check reads the caller's own outlets only: B's trial answers, whatever state A is in.
      await requireEntitlement(f.bCtx, "ordering");
      await requireEntitlement(f.bCtx, "inventory");
    },
  },
  "access.listPinStatus": {
    negative: async (f) => {
      const rows = await listPinStatus(f.B.ownerCtx);
      expect(rows.some((r) => r.userId === f.A.cashier.id)).toBe(false);
      expect(rows.some((r) => r.userId === f.B.cashier.id)).toBe(true);
    },
  },
  "access.setStaffPin": {
    negative: async (f) => {
      await refused(setStaffPin(f.B.ownerCtx, f.A.cashier.id, "4821"), ["not_found"]);
      expect((await listPinStatus(f.A.ownerCtx)).find((r) => r.userId === f.A.cashier.id)?.hasPin).toBe(false);
    },
  },
  "access.clearStaffPin": {
    negative: async (f) => {
      await setStaffPin(f.A.ownerCtx, f.A.cashier.id, "4821");
      await clearStaffPin(f.B.ownerCtx, f.A.cashier.id);
      expect((await listPinStatus(f.A.ownerCtx)).find((r) => r.userId === f.A.cashier.id)?.hasPin).toBe(true);
      await clearStaffPin(f.A.ownerCtx, f.A.cashier.id);
    },
  },
  "access.listSwitchableStaff": {
    negative: async (f) => {
      await setStaffPin(f.A.ownerCtx, f.A.cashier.id, "4821");
      expect((await listSwitchableStaff(f.bCtx)).some((p) => p.userId === f.A.cashier.id)).toBe(false);
      await clearStaffPin(f.A.ownerCtx, f.A.cashier.id);
    },
  },
  "access.verifyStaffPin": {
    negative: async (f) => {
      await setStaffPin(f.A.ownerCtx, f.A.cashier.id, "4821");
      // The right PIN, but from another restaurant: refused exactly like a wrong one.
      await refused(verifyStaffPin(f.bCtx, { userId: f.A.cashier.id, pin: "4821" }), ["validation_failed"]);
      await clearStaffPin(f.A.ownerCtx, f.A.cashier.id);
    },
  },
  "subscriptions.listEnabledAddons": {
    negative: async (f) => {
      // The answer is the caller's own restaurant: B's trial Inventory and the CRM switched on for B.
      expect((await listEnabledAddons(f.bCtx)).sort()).toEqual(["crm", "inventory"]);
    },
  },
  "subscriptions.getSubscriptionBanner": {
    negative: async (f) => {
      const banner = await getSubscriptionBanner(f.bCtx);
      expect(banner.mode).toBe("full");
    },
  },
  "subscriptions.getBillingOverview": {
    negative: async (f) => {
      const overview = await getBillingOverview(f.bCtx);
      const mine = new Set([f.B.branchId, f.B.secondBranchId]);
      expect(overview.outlets.length).toBeGreaterThan(0);
      expect(overview.outlets.every((o) => mine.has(o.branchId))).toBe(true);
      expect(overview.outlets.some((o) => o.branchId === f.A.branchId)).toBe(false);
      expect(overview.payments.every((p) => p.id !== f.aPaymentId)).toBe(true);
    },
  },
  "subscriptions.quoteCheckout": {
    negative: async (f) => {
      await refused(
        quoteCheckout(f.bCtx, { lines: [{ branchId: f.A.branchId, productSlug: "kaleva-pos", durationDays: 30 }] }),
        ["not_found"],
      );
    },
  },
  "subscriptions.createCheckout": {
    negative: async (f) => {
      await refused(
        createCheckout(
          f.bCtx,
          { lines: [{ branchId: f.A.branchId, productSlug: "kaleva-pos", durationDays: 30 }] },
          `iso-cross-${Date.now()}`,
        ),
        ["not_found"],
      );
    },
  },
  "subscriptions.getCheckoutSession": {
    negative: async (f) => {
      // Another restaurant's owner cannot open the pay page data for this payment: row-level security hides it, so it is not found.
      await refused(getCheckoutSession(f.bCtx, f.aPaymentId), ["not_found"]);
    },
  },
  "subscriptions.startAutopay": {
    negative: async (f) => {
      // Another restaurant's outlet cannot be put into this owner's autopay.
      await refused(
        startAutopay(f.bCtx, { lines: [{ branchId: f.A.branchId, productSlug: "kaleva-pos", durationDays: 30 }] }, `iso-auto-${Date.now()}`),
        ["not_found"],
      );
    },
  },
  "subscriptions.cancelAutopay": {
    negative: async (f) => {
      // The other restaurant has no autopay of its own, and cannot reach A's.
      await refused(cancelAutopay(f.bCtx), ["not_found"]);
    },
  },
  "subscriptions.syncAutopay": {
    negative: async (f) => {
      // The other restaurant has no set-up waiting, so there is nothing for it to catch up, and A's stays as it was.
      const [row] = await forSystem((tx) =>
        tx
          .insert(subscriptionAutopay)
          .values({
            organizationId: f.A.orgId,
            provider: "razorpay",
            status: "created",
            idempotencyKey: `iso-sync-${Date.now()}`,
            amountPaise: 100,
            providerSubscriptionId: `sub_isosync${Date.now()}`,
          })
          .returning({ id: subscriptionAutopay.id }),
      );
      expect(await syncAutopay(f.bCtx)).toEqual({ changed: false });
      const [after] = await forSystem((tx) => tx.select({ status: subscriptionAutopay.status }).from(subscriptionAutopay).where(eq(subscriptionAutopay.id, row!.id)));
      expect(after?.status).toBe("created");
    },
  },
  "subscriptions.getAutopayCheckoutSession": {
    negative: async (f) => {
      const [row] = await forSystem((tx) =>
        tx
          .insert(subscriptionAutopay)
          .values({
            organizationId: f.A.orgId,
            provider: "razorpay",
            status: "created",
            idempotencyKey: `iso-session-${Date.now()}`,
            amountPaise: 100,
            providerSubscriptionId: `sub_iso${Date.now()}`,
          })
          .returning({ id: subscriptionAutopay.id }),
      );
      await refused(getAutopayCheckoutSession(f.bCtx, row!.id), ["not_found"]);
    },
  },
  "subscriptions.setAddonRenewal": {
    negative: async (f) => {
      await refused(
        setAddonRenewal(f.bCtx, { branchId: f.A.branchId, productSlug: "inventory", renew: false }),
        ["not_found"],
      );
    },
  },
  "subscriptions.simulateProviderOutcome": {
    negative: async (f) => {
      const started = await createCheckout(
        f.A.ownerCtx,
        { lines: [{ branchId: f.A.branchId, productSlug: "kaleva-pos", durationDays: 30 }] },
        `iso-sim-${Date.now()}`,
      );
      await refused(
        simulateProviderOutcome(f.bCtx, { kind: "payment", id: started.paymentId, outcome: "success" }),
        ["not_found"],
      );
    },
  },
  "subscriptions.runBillingSweep": {
    exempt: "Background job under the system scope, called only by the cron route with the CRON_SECRET.",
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
  "platform.setAiProvider": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.readSystemConfig": {
    exempt: "Super Admin platform realm. Global settings, no tenant data.",
  },
  "menu.currentVisionProvider": {
    exempt: "Reads one global setting (the AI provider). Returns no tenant data.",
  },
  "menu.readingEnabled": { coveredBy: "menu.currentVisionProvider" },
  "platform.getPlatformOverview": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.listRestaurants": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.getRestaurantProfile": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.listPlatformActivity": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.readBillingSettings": {
    exempt: "Super Admin platform realm. Global billing settings, no tenant data.",
  },
  "platform.saveBillingConfig": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "subscriptions.listPublicPricing": {
    exempt: "Public site. Reads the global product catalogue and active prices, no restaurant data, read-only.",
  },
  "platform.listCatalog": {
    exempt: "Super Admin platform realm. Global catalogue and prices, no tenant data.",
  },
  "platform.saveProduct": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.savePrice": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.listPromos": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.savePromo": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.getOrganizationBilling": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.recordOfflinePayment": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.grantEntitlementDays": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.refundSubscriptionPayment": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.extendTrial": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.listAdmins": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.addAdmin": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.setAdminStatus": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.revokeAdminSessions": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.changeOwnPassword": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.readAnnouncement": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.setAnnouncement": {
    exempt: "Super Admin platform realm. Not reachable with a restaurant credential.",
  },
  "platform.currentAnnouncement": {
    exempt: "Reads one global setting (the announcement). Returns no tenant data.",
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
      // The job it queues belongs to the caller's restaurant only.
      const { exportId } = await exportTenantData(f.bCtx);
      const mineB = await listExports(f.bCtx);
      expect(mineB.some((e) => e.id === exportId)).toBe(true);
      const mineA = await listExports(f.A.ownerCtx);
      expect(mineA.some((e) => e.id === exportId)).toBe(false);
    },
  },

  // Completions: email jobs, exports, billing webhooks, dunning, deletion, online payments
  "mail.unsubscribeByToken": {
    exempt:
      "Public. The signed token names one restaurant and one address; a token cannot be made for another restaurant.",
  },
  "mail.processEmailJobs": {
    exempt: "Background job under the system scope, called only by the cron route with the CRON_SECRET.",
  },
  "mail.unsubscribe": { coveredBy: "mail.unsubscribeByToken" },
  "exports.enqueueExport": {
    negative: async (f) => {
      const { exportId } = await enqueueExport(f.bCtx, { kind: "tenant_data", what: "Isolation export" });
      expect((await listExports(f.A.ownerCtx)).some((e) => e.id === exportId)).toBe(false);
    },
  },
  "exports.listExports": {
    negative: async (f) => {
      const mine = await listExports(f.bCtx);
      expect(mine.some((e) => e.id === f.aExportId)).toBe(false);
    },
  },
  "exports.getExportDownload": {
    negative: async (f) => {
      // A valid token for restaurant A, presented by restaurant B, is the same as a bad link.
      const token = signValue(
        { e: f.aExportId, o: f.A.orgId },
        serverEnv().DATA_ENCRYPTION_KEY as string,
        "export-download",
        60_000,
      );
      await refused(getExportDownload(f.bCtx, token));
    },
  },
  "exports.runExportJobs": {
    exempt: "Background job under the system scope, called only by the cron route with the CRON_SECRET.",
  },
  "subscriptions.listMyInvoices": {
    negative: async (f) => {
      const mine = await listMyInvoices(f.bCtx);
      expect(mine.some((i) => i.id === f.aInvoiceId)).toBe(false);
    },
  },
  "subscriptions.getMyInvoice": {
    negative: async (f) => {
      await refused(getMyInvoice(f.bCtx, f.aInvoiceId));
    },
  },
  "subscriptions.handleBillingWebhook": {
    exempt:
      "Public webhook. Refused unless the body is signed with the shared secret; the signed event names the restaurant it changes.",
  },
  "subscriptions.executeDueDeletions": {
    exempt: "Background job under the system scope, called only by the cron route with the CRON_SECRET.",
  },
  "billing.createPayLink": {
    negative: async (f) => {
      await refused(createPayLink(f.bCtx, f.aBillId));
    },
  },
  "billing.listOnlineAttempts": {
    negative: async (f) => {
      expect(await listOnlineAttempts(f.bCtx, f.aBillId)).toEqual([]);
    },
  },
  "billing.getOnlinePaymentSetup": {
    negative: async (f) => {
      const setup = await getOnlinePaymentSetup(f.bCtx, f.aBillId);
      expect(setup.attempts).toEqual([]);
    },
  },
  "billing.getPayPage": {
    negative: async () => {
      // A link nobody signed shows nothing.
      expect(await getPayPage("not-a-real-token")).toBeNull();
    },
  },
  "billing.startOnlinePayment": {
    negative: async () => {
      await refused(startOnlinePayment("not-a-real-token"));
    },
  },
  "billing.handlePaymentWebhook": {
    exempt:
      "Public webhook. Refused unless the body is signed with the shared secret; only a verified event records a payment.",
  },
  "billing.simulateGatewayPayment": {
    exempt: "Sandbox only (ENABLE_DEV_UI). Sends the same signed webhook a gateway would; refused in production.",
  },
  "billing.createPayLinkAction": { coveredBy: "billing.createPayLink" },
  "pay.start": { coveredBy: "billing.startOnlinePayment" },
  "pay.sandbox": { coveredBy: "billing.simulateGatewayPayment" },
  "route:jobs.email": { exempt: "Cron route. Needs the CRON_SECRET bearer token and takes no input." },
  "route:jobs.daily": { exempt: "Cron route. Needs the CRON_SECRET bearer token and takes no input." },
  "route:jobs.exports": { exempt: "Cron route. Needs the CRON_SECRET bearer token and takes no input." },
  "route:webhooks.billing": { coveredBy: "subscriptions.handleBillingWebhook" },
  "route:webhooks.payments": { coveredBy: "billing.handlePaymentWebhook" },
  "route:exports.download": { coveredBy: "exports.getExportDownload" },

  // Phase 9 back office (every one acts as tenant B against tenant A's rows)
  "inventory.listIngredients": { negative: async (f) => refused(listIngredients(f.bCtx, f.A.branchId)) },
  "inventory.listMovements": { negative: async (f) => refused(listMovements(f.bCtx, f.A.branchId)) },
  "inventory.getStockValuation": { negative: async (f) => refused(getStockValuation(f.bCtx, f.A.branchId)) },
  "inventory.createIngredient": {
    negative: async (f) => refused(createIngredient(f.bCtx, f.A.branchId, { name: "Intruder flour", unit: "kg" })),
  },
  "inventory.updateIngredient": {
    negative: async (f) => refused(updateIngredient(f.bCtx, f.B.branchId, f.aIngredientId, { name: "Hijacked" })),
  },
  "inventory.receiveStock": {
    negative: async (f) =>
      refused(receiveStock(f.bCtx, f.B.branchId, { ingredientId: f.aIngredientId, quantity: 1, unitCostPaise: 100 })),
  },
  "inventory.adjustStock": {
    negative: async (f) =>
      refused(adjustStock(f.bCtx, f.B.branchId, { ingredientId: f.aIngredientId, countedQuantity: 1, reason: "intruder" })),
  },
  "inventory.wasteStock": {
    negative: async (f) =>
      refused(wasteStock(f.bCtx, f.B.branchId, { ingredientId: f.aIngredientId, quantity: 1, reason: "intruder" })),
  },
  "inventory.transferStock": {
    negative: async (f) =>
      refused(
        transferStock(f.bCtx, { fromBranchId: f.A.branchId, toBranchId: f.B.branchId, ingredientId: f.aIngredientId, quantity: 1 }),
      ),
  },
  "inventory.getRecipe": {
    negative: async (f) => {
      expect(await getRecipe(f.bCtx, f.aItemId)).toEqual([]);
    },
  },
  "inventory.saveRecipe": { negative: async (f) => refused(saveRecipe(f.bCtx, f.aItemId, [])) },
  "inventory.getBackOfficeSettings": {
    negative: async (f) => {
      // B reads its own settings, never A's.
      await saveBackOfficeSettings(f.A.ownerCtx, { allowNegativeStock: true, purchaseApprovalAbovePaise: 999, expenseApprovalAbovePaise: null });
      const mine = await getBackOfficeSettings(f.bCtx);
      expect(mine.allowNegativeStock).toBe(false);
      expect(mine.purchaseApprovalAbovePaise).toBeNull();
      await saveBackOfficeSettings(f.A.ownerCtx, { allowNegativeStock: false, purchaseApprovalAbovePaise: null, expenseApprovalAbovePaise: null });
    },
  },
  "inventory.saveBackOfficeSettings": {
    negative: async (f) => {
      await saveBackOfficeSettings(f.bCtx, { allowNegativeStock: true, purchaseApprovalAbovePaise: 12345, expenseApprovalAbovePaise: null });
      const a = await getBackOfficeSettings(f.A.ownerCtx);
      expect(a.purchaseApprovalAbovePaise).not.toBe(12345);
      await saveBackOfficeSettings(f.bCtx, { allowNegativeStock: false, purchaseApprovalAbovePaise: null, expenseApprovalAbovePaise: null });
    },
  },
  "purchasing.listSuppliers": {
    negative: async (f) => {
      expect((await listSuppliers(f.bCtx)).some((s) => s.id === f.aSupplierId)).toBe(false);
    },
  },
  "purchasing.createSupplier": {
    negative: async (f) => {
      // The same name in another restaurant is its own supplier, and A's list does not change.
      const before = (await listSuppliers(f.A.ownerCtx)).length;
      await createSupplier(f.bCtx, { name: "Iso supplier" });
      expect((await listSuppliers(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "purchasing.updateSupplier": { negative: async (f) => refused(updateSupplier(f.bCtx, f.aSupplierId, { name: "Hijacked" })) },
  "purchasing.createPurchaseOrder": {
    negative: async (f) =>
      refused(
        createPurchaseOrder(f.bCtx, f.B.branchId, {
          supplierId: f.aSupplierId,
          lines: [{ ingredientId: f.aIngredientId, quantity: 1, unitCostPaise: 100 }],
        }),
      ),
  },
  "purchasing.listPurchaseOrders": { negative: async (f) => refused(listPurchaseOrders(f.bCtx, f.A.branchId)) },
  "purchasing.getPurchaseOrder": { negative: async (f) => refused(getPurchaseOrder(f.bCtx, f.aPoId)) },
  "purchasing.sendPurchaseOrder": { negative: async (f) => refused(sendPurchaseOrder(f.bCtx, f.aPoId)) },
  "purchasing.cancelPurchaseOrder": { negative: async (f) => refused(cancelPurchaseOrder(f.bCtx, f.aPoId, "intruder")) },
  "purchasing.receivePurchaseOrder": { negative: async (f) => refused(receivePurchaseOrder(f.bCtx, f.aPoId, [])) },
  "purchasing.recordSupplierInvoice": {
    negative: async (f) =>
      refused(
        recordSupplierInvoice(f.bCtx, f.B.branchId, {
          supplierId: f.aSupplierId,
          invoiceNumber: "X1",
          invoiceDate: "2026-10-22",
          amountPaise: 100,
        }),
      ),
  },
  "purchasing.listSupplierInvoices": { negative: async (f) => refused(listSupplierInvoices(f.bCtx, f.A.branchId)) },
  "purchasing.markSupplierInvoicePaid": { negative: async (f) => refused(markSupplierInvoicePaid(f.bCtx, f.aSupplierInvoiceId)) },
  "expenses.listExpenseCategories": {
    negative: async (f) => {
      expect((await listExpenseCategories(f.bCtx)).some((c) => c.id === f.aExpenseCategoryId)).toBe(false);
    },
  },
  "expenses.createExpenseCategory": {
    negative: async (f) => {
      const before = (await listExpenseCategories(f.A.ownerCtx)).length;
      await createExpenseCategory(f.bCtx, { name: "Iso rent" });
      expect((await listExpenseCategories(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "expenses.createExpense": {
    negative: async (f) =>
      refused(
        createExpense(f.bCtx, f.A.branchId, {
          categoryId: f.aExpenseCategoryId,
          amountPaise: 100,
          expenseDate: "2026-10-22",
          paymentStatus: "paid",
        }),
      ),
  },
  "expenses.listExpenses": { negative: async (f) => refused(listExpenses(f.bCtx, f.A.branchId)) },
  "expenses.markExpensePaid": { negative: async (f) => refused(markExpensePaid(f.bCtx, f.aExpenseId)) },
  "expenses.decideExpense": { negative: async (f) => refused(decideExpense(f.bCtx, f.aExpenseId, { approve: true })) },
  "expenses.uploadReceipt": {
    negative: async (f) => refused(uploadReceipt(f.bCtx, f.A.branchId, Buffer.from("x"))),
  },
  "expenses.getExpenseReceipt": {
    negative: async (f) => refused(getExpenseReceipt(f.bCtx, f.aExpenseId)),
  },
  "expenses.getExpenseSummary": {
    negative: async (f) => refused(getExpenseSummary(f.bCtx, f.A.branchId, { from: "2026-10-01", to: "2026-10-31" })),
  },
  "crm.createCustomer": {
    negative: async (f) => {
      // The same number is a different guest in another restaurant.
      const before = (await listCustomers(f.A.ownerCtx)).length;
      await createCustomer(f.bCtx, { name: "Iso Guest", phone: "9876500001" });
      expect((await listCustomers(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "crm.listCustomers": {
    negative: async (f) => {
      expect((await listCustomers(f.bCtx)).some((c) => c.id === f.aCustomerId)).toBe(false);
    },
  },
  "crm.getRecognisedGuest": {
    negative: async (f) => {
      // Recognised at restaurant A, a stranger at restaurant B.
      expect(await getRecognisedGuest(f.aTable, f.aLinkedAccountId)).not.toBeNull();
      expect(await getRecognisedGuest(f.bTable, f.aLinkedAccountId)).toBeNull();
    },
  },
  "crm.forgetRecognisedGuest": {
    negative: async (f) => {
      // Forgetting at B removes nothing at A.
      expect(await forgetRecognisedGuest(f.bTable, f.aLinkedAccountId)).toEqual({ removed: false });
      expect(await getRecognisedGuest(f.aTable, f.aLinkedAccountId)).not.toBeNull();
    },
  },
  "customer.forgetMe": { coveredBy: "crm.forgetRecognisedGuest" },
  "crm.getCustomer": { negative: async (f) => refused(getCustomer(f.bCtx, f.aCustomerId)) },
  "crm.revealCustomerPhone": { negative: async (f) => refused(revealCustomerPhone(f.bCtx, f.aCustomerId)) },
  "crm.updateCustomer": { negative: async (f) => refused(updateCustomer(f.bCtx, f.aCustomerId, { name: "Hijacked" })) },
  "crm.setCustomerConsent": { negative: async (f) => refused(setCustomerConsent(f.bCtx, f.aCustomerId, "marketing_sms", true)) },
  "crm.listMarketingAudience": {
    negative: async (f) => {
      // B has the CRM module here, and its audience holds B's own guests only. A's guest is never in it.
      expect((await listMarketingAudience(f.bCtx)).map((g) => g.id)).not.toContain(f.aCustomerId);
    },
  },
  "crm.exportCustomers": {
    negative: async (f) => {
      // B's export holds exactly B's own guests, never A's.
      const out = await exportCustomers(f.B.ownerCtx);
      expect(out.count).toBe((await listCustomers(f.B.ownerCtx)).length);
      const cashier = await f.B.cashierCtx();
      await refused(exportCustomers(cashier), ["forbidden"]);
    },
  },
  "route:customers.export": { coveredBy: "crm.exportCustomers" },
  "crm.getRetentionSummary": {
    negative: async (f) => {
      // Tenant B counts only its own guests, whatever other checks have added to either side.
      const mine = await getRetentionSummary(f.bCtx);
      expect(mine.guests).toBe((await listCustomers(f.bCtx)).length);
    },
  },
  "crm.getLoyaltyRules": {
    negative: async (f) => {
      await saveLoyaltyRules(f.A.ownerCtx, { enabled: true, pointsPerBlock: 7, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 10 });
      expect((await getLoyaltyRules(f.bCtx)).pointsPerBlock).not.toBe(7);
      await saveLoyaltyRules(f.A.ownerCtx, { enabled: false, pointsPerBlock: 1, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 10 });
    },
  },
  "crm.saveLoyaltyRules": {
    negative: async (f) => {
      await saveLoyaltyRules(f.bCtx, { enabled: true, pointsPerBlock: 9, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 10 });
      expect((await getLoyaltyRules(f.A.ownerCtx)).pointsPerBlock).not.toBe(9);
    },
  },
  "crm.linkBillToCustomer": { negative: async (f) => refused(linkBillToCustomer(f.bCtx, f.aCustomerId, f.aBillId)) },
  "crm.adjustLoyaltyPoints": { negative: async (f) => refused(adjustLoyaltyPoints(f.bCtx, f.aCustomerId, 5, "intruder")) },
  "crm.redeemLoyaltyPoints": {
    negative: async (f) => {
      // Rules are on for B (set above), so the refusal comes from A's bill being invisible, not from the switch.
      await saveLoyaltyRules(f.bCtx, { enabled: true, pointsPerBlock: 1, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 1 });
      await refused(redeemLoyaltyPoints(f.bCtx, f.aCustomerId, f.aBillId, 5));
    },
  },
  "crm.createCoupon": {
    negative: async (f) => {
      const before = (await listCoupons(f.A.ownerCtx)).length;
      await createCoupon(f.bCtx, { code: "ISOCOUP", type: "percent", value: 1000 });
      expect((await listCoupons(f.A.ownerCtx)).length).toBe(before);
    },
  },
  "crm.listCoupons": {
    negative: async (f) => {
      expect((await listCoupons(f.bCtx)).some((c) => c.id === f.aCouponId)).toBe(false);
    },
  },
  "crm.setCouponActive": { negative: async (f) => refused(setCouponActive(f.bCtx, f.aCouponId, false)) },
  "crm.applyCouponToBill": { negative: async (f) => refused(applyCouponToBill(f.bCtx, f.aBillId, "ISOCOUP")) },
  "crm.releaseCouponForVoidedBill": { negative: async (f) => refused(releaseCouponForVoidedBill(f.bCtx, f.aBillId)) },
  "crm.getFeedbackSummary": { negative: async (f) => refused(getFeedbackSummary(f.bCtx, f.A.branchId)) },
  "crm.submitFeedback": { negative: async () => refused(submitFeedback("not-a-real-token", 5)) },
  "translations.listTranslatable": {
    negative: async (f) => {
      expect((await listTranslatable(f.bCtx)).some((r) => r.id === f.aItemId || r.id === f.aCategoryId)).toBe(false);
    },
  },
  "translations.saveItemTranslation": { negative: async (f) => refused(saveItemTranslation(f.bCtx, f.aItemId, { name: "हैक" })) },
  "translations.saveCategoryTranslation": { negative: async (f) => refused(saveCategoryTranslation(f.bCtx, f.aCategoryId, { name: "हैक" })) },
  "customer.google": {
    exempt:
      "Starts a Google sign-in for one customer and can only return to a table menu. Touches no restaurant data. Covered by tests/integration/customer-signin.test.ts.",
  },
  "route:customerAuth.callback": {
    exempt:
      "Receives the browser coming back from Google for the customer realm. Touches no restaurant data. Covered by tests/integration/customer-signin.test.ts.",
  },
  "guest.setLocale": { exempt: "Sets the guest's own language cookie. Touches no restaurant data." },
  "guest.submitFeedback": { coveredBy: "crm.submitFeedback" },
  "inventory.createIngredientAction": { coveredBy: "inventory.createIngredient" },
  "inventory.updateIngredientAction": { coveredBy: "inventory.updateIngredient" },
  "inventory.receiveStockAction": { coveredBy: "inventory.receiveStock" },
  "inventory.adjustStockAction": { coveredBy: "inventory.adjustStock" },
  "inventory.wasteStockAction": { coveredBy: "inventory.wasteStock" },
  "inventory.transferStockAction": { coveredBy: "inventory.transferStock" },
  "inventory.saveRecipeAction": { coveredBy: "inventory.saveRecipe" },
  "inventory.saveSettingsAction": { coveredBy: "inventory.saveBackOfficeSettings" },
  "purchasing.createSupplierAction": { coveredBy: "purchasing.createSupplier" },
  "purchasing.updateSupplierAction": { coveredBy: "purchasing.updateSupplier" },
  "purchasing.createPurchaseOrderAction": { coveredBy: "purchasing.createPurchaseOrder" },
  "purchasing.sendPurchaseOrderAction": { coveredBy: "purchasing.sendPurchaseOrder" },
  "purchasing.cancelPurchaseOrderAction": { coveredBy: "purchasing.cancelPurchaseOrder" },
  "purchasing.receivePurchaseOrderAction": { coveredBy: "purchasing.receivePurchaseOrder" },
  "purchasing.recordSupplierInvoiceAction": { coveredBy: "purchasing.recordSupplierInvoice" },
  "purchasing.markSupplierInvoicePaidAction": { coveredBy: "purchasing.markSupplierInvoicePaid" },
  "expenses.createExpenseAction": { coveredBy: "expenses.createExpense" },
  "expenses.createExpenseCategoryAction": { coveredBy: "expenses.createExpenseCategory" },
  "expenses.markExpensePaidAction": { coveredBy: "expenses.markExpensePaid" },
  "expenses.decideExpenseAction": { coveredBy: "expenses.decideExpense" },
  "crm.createCustomerAction": { coveredBy: "crm.createCustomer" },
  "crm.updateCustomerAction": { coveredBy: "crm.updateCustomer" },
  "crm.setConsentAction": { coveredBy: "crm.setCustomerConsent" },
  "crm.revealPhoneAction": { coveredBy: "crm.revealCustomerPhone" },
  "crm.adjustPointsAction": { coveredBy: "crm.adjustLoyaltyPoints" },
  "crm.linkBillAction": { coveredBy: "crm.linkBillToCustomer" },
  "crm.redeemPointsAction": { coveredBy: "crm.redeemLoyaltyPoints" },
  "crm.saveLoyaltyRulesAction": { coveredBy: "crm.saveLoyaltyRules" },
  "crm.createCouponAction": { coveredBy: "crm.createCoupon" },
  "crm.setCouponActiveAction": { coveredBy: "crm.setCouponActive" },
  "crm.applyCouponAction": { coveredBy: "crm.applyCouponToBill" },
  "translations.saveTranslationAction": { coveredBy: "translations.saveItemTranslation" },

  // Phase 8 Actions
  "settings.setPin": { coveredBy: "access.setStaffPin" },
  "settings.clearPin": { coveredBy: "access.clearStaffPin" },
  "access.switchStaff": { coveredBy: "access.verifyStaffPin" },
  "access.lockDevice": { exempt: "Ends the caller's own shared-device takeover and returns to the account the device signed in with." },
  "settings.quoteCheckout": { coveredBy: "subscriptions.quoteCheckout" },
  "settings.startCheckout": { coveredBy: "subscriptions.createCheckout" },
  "settings.startAutopay": { coveredBy: "subscriptions.startAutopay" },
  "settings.cancelAutopay": { coveredBy: "subscriptions.cancelAutopay" },
  "settings.setAddonRenewal": { coveredBy: "subscriptions.setAddonRenewal" },
  "settings.simulateProvider": { coveredBy: "subscriptions.simulateProviderOutcome" },
  "settings.requestDeletion": { coveredBy: "subscriptions.requestTenantDeletion" },
  "settings.cancelDeletion": { coveredBy: "subscriptions.cancelTenantDeletion" },
  "settings.exportData": { coveredBy: "subscriptions.exportTenantData" },
  "platform.action.suspendTenant": { coveredBy: "platform.suspendTenant" },
  "platform.action.reactivateTenant": { coveredBy: "platform.reactivateTenant" },
  "platform.action.setFlagOverride": { coveredBy: "platform.setFeatureFlagOverride" },
  "platform.action.setAiProvider": { coveredBy: "platform.setAiProvider" },
  "platform.action.saveProduct": { coveredBy: "platform.saveProduct" },
  "platform.action.savePrice": { coveredBy: "platform.savePrice" },
  "platform.action.savePromo": { coveredBy: "platform.savePromo" },
  "platform.action.saveBillingConfig": { coveredBy: "platform.saveBillingConfig" },
  "platform.action.recordOfflinePayment": { coveredBy: "platform.recordOfflinePayment" },
  "platform.action.grantDays": { coveredBy: "platform.grantEntitlementDays" },
  "platform.action.refundPayment": { coveredBy: "platform.refundSubscriptionPayment" },
  "platform.action.extendTrial": { coveredBy: "platform.extendTrial" },
  "platform.action.setAnnouncement": { coveredBy: "platform.setAnnouncement" },
  "platform.action.addAdmin": { coveredBy: "platform.addAdmin" },
  "platform.action.setAdminStatus": { coveredBy: "platform.setAdminStatus" },
  "platform.action.revokeAdminSessions": { coveredBy: "platform.revokeAdminSessions" },
  "platform.action.changePassword": { coveredBy: "platform.changeOwnPassword" },
};
