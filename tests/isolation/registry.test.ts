import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  inviteTeamMember,
  listTeam,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import { createStation } from "@/modules/stations";
import { createArea, createTable, getTableQr } from "@/modules/tables";
import { addWaitlistEntry, createReservation } from "@/modules/reservations";
import { addDays, localDate } from "@/lib/time";
import { addTaxRate, saveTaxDetails } from "@/modules/taxes";
import {
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  setCategoryStatus,
  setItemStatus,
} from "@/modules/menu";
import {
  callWaiter,
  confirmOrder,
  getTableBoard,
  listTickets,
  participantTokenFor,
  placeOrder,
} from "@/modules/orders";
import { getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import { getPublicPageSettings, savePublicPageSettings, setHandle } from "@/modules/publicpage";
import { operationRegistry } from "@/lib/http/pipeline";
import { withScope } from "@/lib/db/scope";
import { issueServiceInvoice } from "@/modules/subscriptions";
import { enqueueExport } from "@/modules/exports";
import { createIngredient } from "@/modules/inventory";
import { createPurchaseOrder, createSupplier, recordSupplierInvoice } from "@/modules/purchasing";
import { createExpense, createExpenseCategory } from "@/modules/expenses";
import { createCoupon, createCustomer } from "@/modules/crm";
import { MemoryFileStore, overrideFileStore } from "@/lib/storage";
import { REGISTRY, type Fixture } from "./registry";
import { enableCrm, makeTenant, uniqueEmail } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { customerAccountLinks, customerUsers } from "../support/tables";

/**
 * Tenant-isolation suite (Tech_1.3.5, HLD_1.3.3). Seeds two tenants, then for every registered
 * operation tries tenant B's credentials against tenant A's identifiers and expects a refusal.
 * It also fails when an operation exists without a registry entry, so a new endpoint cannot
 * be merged without its negative test.
 */
const harness = withTestDatabase();
let fixture: Fixture;

beforeAll(async () => {
  harness.db();
  overrideFileStore(new MemoryFileStore());
  // Importing the module indexes registers their services; operations in the app are loaded below.
  await import("@/modules/access");
  await import("@/modules/tenancy");
  await import("@/modules/onboarding");
  await import("@/modules/outlets");
  await import("@/modules/stations");
  await import("@/modules/tables");
  await import("@/modules/taxes");
  await import("@/modules/publicpage");
  await import("@/modules/menu");
  await import("@/modules/menu-extract");
  await import("@/modules/orders");
  await import("@/modules/billing");
  await import("@/modules/reports");
  await import("@/modules/platform");
  await import("@/modules/subscriptions");
  await import("@/modules/exports");
  await import("@/modules/mail");
  await import("@/modules/inventory");
  await import("@/modules/purchasing");
  await import("@/modules/expenses");
  await import("@/modules/crm");
  await import("@/modules/translations");
  await loadAppOperations();
  const A = await makeTenant("isoa");
  const B = await makeTenant("isob");
  // The guest book is the CRM add-on, so both restaurants have it. The negatives test who owns a guest, not what was bought.
  await enableCrm(A.orgId);
  await enableCrm(B.orgId);
  const invite = await inviteTeamMember(A.ownerCtx, {
    email: uniqueEmail("isolation-invitee"),
    kind: "staff",
    permissionSetId: A.sets["waiter"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  const aAssignmentId = (await listTeam(A.ownerCtx)).members.find((m) => m.userId === A.cashier.id)
    ?.assignments[0]?.id as string;
  const aStation = await createStation(A.ownerCtx, A.branchId, { name: "Isolation bar" });
  const aArea = await createArea(A.ownerCtx, A.branchId, "Isolation rooftop");
  const aTable = await createTable(A.ownerCtx, A.branchId, { label: "Iso 1", seats: 2 });
  const aHandle = `iso-a-${Date.now().toString(36)}`;
  await setHandle(A.ownerCtx, aHandle);
  const aTaxRateName = "Isolation A only";
  await addTaxRate(A.ownerCtx, { name: aTaxRateName, ratePercent: 5 });
  await saveTaxDetails(A.ownerCtx, { gstRegistered: false, legalName: "Isolation A Pvt Ltd" });
  const aTagline = "Isolation A tagline";
  const aPage = await getPublicPageSettings(A.ownerCtx);
  await savePublicPageSettings(A.ownerCtx, {
    ...aPage,
    accentCustom: undefined,
    tagline: aTagline,
  });
  const aCategory = await createCategory(A.ownerCtx, { name: "Isolation starters" });
  const aItem = await createItem(A.ownerCtx, {
    categoryId: aCategory.id,
    name: "Isolation tikka",
    dietaryMark: "veg",
    taxRateName: aTaxRateName,
    variants: [{ name: "Regular", pricePaise: 25000 }],
  });
  const aGroup = await createGroup(A.ownerCtx, {
    name: "Isolation dips",
    minSelect: 0,
    maxSelect: 2,
    modifiers: [{ name: "Mint", priceDeltaPaise: 1000 }],
  });
  await attachGroup(A.ownerCtx, aItem.id, aGroup.id);
  await setCategoryStatus(A.ownerCtx, aCategory.id, "published");
  await setItemStatus(A.ownerCtx, aItem.id, "published");
  const toTable = async (t: typeof A, label: string) => {
    const table = await createTable(t.ownerCtx, t.branchId, { label, seats: 2 });
    const qr = await getTableQr(t.ownerCtx, table.id);
    return {
      organizationId: t.orgId,
      branchId: t.branchId,
      tableId: table.id,
      test: false,
      token: qr.url.split("/t/")[1] as string,
    };
  };
  const aOrderTable = await toTable(A, "Iso order A");
  const bOrderTable = await toTable(B, "Iso order B");
  const guestKey = `isolation-guest-${Date.now()}`;
  const placed = await placeOrder(aOrderTable, null, guestKey, {
    cart: { lines: [{ itemId: aItem.id, variantId: aItem.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Isolation guest", phone: "9876543210" },
  });
  const aGuestToken = participantTokenFor(guestKey, aOrderTable.tableId);
  const waiterCall = await callWaiter(aOrderTable, aGuestToken);
  const aReservation = await createReservation(A.ownerCtx, A.branchId, {
    guestName: "Booked Guest",
    phone: "9876543210",
    partySize: 2,
    date: addDays(localDate(new Date()), 3),
    time: "19:00",
    tableId: aTable.id,
  });
  const aWaiting = await addWaitlistEntry(A.ownerCtx, A.branchId, {
    guestName: "Waiting Guest",
    phone: "9876543211",
    partySize: 2,
    quotedWaitMinutes: 15,
  });
  await confirmOrder(A.ownerCtx, placed.order.id);
  const aTickets = await listTickets(A.ownerCtx, A.branchId);
  const aTicketId = aTickets[0]!.id;

  const placed2 = await placeOrder(aOrderTable, null, `isolation-guest-2-${Date.now()}`, {
    cart: { lines: [{ itemId: aItem.id, variantId: aItem.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Isolation guest 2", phone: "9876543210" },
  });

  const aBoard = await getTableBoard(A.ownerCtx, A.branchId);
  const aSessionId = aBoard.find((t) => t.tableId === aOrderTable.tableId)?.sessionId ?? "";

  const aBill = await getOrCreateBillForSession(A.ownerCtx, aSessionId);
  const aBillLineId = aBill.lines[0]?.id ?? "";
  const aPayment = await recordPayment(A.ownerCtx, aBill.id, {
    method: "cash",
    amountPaise: 1000,
    idempotencyKey: "iso-seed-pay-1",
  });

  // A service invoice and a queued export that belong to A.
  const aInvoice = await withScope({ orgId: A.orgId, branchIds: "*", system: true }, (tx) =>
    issueServiceInvoice(tx, {
      organizationId: A.orgId,
      subscriptionId: null,
      description: "Isolation plan, monthly",
      totalPaise: 118000,
      periodStart: new Date(),
      periodEnd: new Date(Date.now() + 30 * 86_400_000),
      providerPaymentId: `iso-pay-${Date.now()}`,
    }),
  );
  const aExport = await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Isolation export" });

  // Phase 9 rows that belong to A.
  const aIngredient = await createIngredient(A.ownerCtx, A.branchId, {
    name: "Iso flour",
    unit: "kg",
    openingQuantity: 10,
    costPaisePerUnit: 5000,
  });
  const aSupplier = await createSupplier(A.ownerCtx, { name: "Iso supplier" });
  const aPo = await createPurchaseOrder(A.ownerCtx, A.branchId, {
    supplierId: aSupplier.id,
    lines: [{ ingredientId: aIngredient.id, quantity: 5, unitCostPaise: 5000 }],
  });
  const aSupplierInvoice = await recordSupplierInvoice(A.ownerCtx, A.branchId, {
    supplierId: aSupplier.id,
    invoiceNumber: "ISO-1",
    invoiceDate: "2026-10-22",
    amountPaise: 25000,
  });
  const aExpenseCategory = await createExpenseCategory(A.ownerCtx, { name: "Iso rent" });
  const aExpense = await createExpense(A.ownerCtx, A.branchId, {
    categoryId: aExpenseCategory.id,
    amountPaise: 50000,
    expenseDate: "2026-10-22",
    paymentStatus: "pending",
  });
  const aCustomer = await createCustomer(A.ownerCtx, { name: "Iso Guest", phone: "9876500001" });
  const aCoupon = await createCoupon(A.ownerCtx, { code: "ISOCOUP", type: "percent", value: 1000 });
  // A customer's Google account that staff at restaurant A have linked to the guest above (issue #76).
  const aLinkedAccountId = randomUUID();
  await harness.db().owner.db.insert(customerUsers).values({
    id: aLinkedAccountId,
    name: "Iso Guest",
    email: `iso-link-${aLinkedAccountId}@example.test`,
    emailVerified: true,
  });
  await withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
    tx.insert(customerAccountLinks).values({
      organizationId: A.orgId,
      customerUserId: aLinkedAccountId,
      customerId: aCustomer.id,
    }),
  );
  fixture = {
    aLinkedAccountId,
    aIngredientId: aIngredient.id,
    aSupplierId: aSupplier.id,
    aPoId: aPo.id,
    aSupplierInvoiceId: aSupplierInvoice.id,
    aExpenseCategoryId: aExpenseCategory.id,
    aExpenseId: aExpense.id,
    aCustomerId: aCustomer.id,
    aCouponId: aCoupon.id,
    aInvoiceId: aInvoice.id,
    aExportId: aExport.exportId,
    aCategoryId: aCategory.id,
    aItemId: aItem.id,
    aGroupId: aGroup.id,
    aVariantId: aItem.variants[0]!.id,
    aTable: aOrderTable,
    bTable: bOrderTable,
    aGuestToken,
    aTikkaId: aItem.id,
    aTikkaVariantId: aItem.variants[0]!.id,
    aStationId: aStation.id,
    aAreaId: aArea.id,
    aTableId: aTable.id,
    aHandle,
    aTaxRateName,
    aTagline,
    A,
    B,
    bCtx: (await loadTenantContext({ userId: B.owner.id, orgId: B.orgId })) as TenantContext,
    aSetId: A.sets["cashier"] as string,
    aAssignmentId,
    aInvitation: { id: invite.invitationId, token: invite.token },
    aOrderId: placed.order.id,
    aPendingOrderId: placed2.order.id,
    aSessionId,
    aTicketId,
    aServiceRequestId: waiterCall.requestId,
    aReservationId: aReservation.id,
    aWaitlistId: aWaiting.id,
    aBillId: aBill.id,
    aBillLineId,
    aPaymentId: aPayment.paymentId,
  };
}, 180_000);

/** Loads every Server Action and Route Handler file so that the operations they define are registered. */
async function loadAppOperations(): Promise<void> {
  const root = join(process.cwd(), "src", "app");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/(^|[\\/])(actions|route)\.ts$/.test(full)) files.push(full);
    }
  };
  walk(root);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (!/FormAction|pipeline|defineService|registerOperation/.test(text)) continue;
    await import(/* @vite-ignore */ file);
  }
}

describe("registry", () => {
  it("lists every registered operation, and nothing stale", () => {
    const registered = [...operationRegistry.keys()].sort();
    const listed = Object.keys(REGISTRY).sort();
    const missing = registered.filter((n) => !listed.includes(n));
    const stale = listed.filter((n) => !registered.includes(n));
    expect({ missing, stale }).toEqual({ missing: [], stale: [] });
  });

  it("gives every tenant-scoped operation a negative test, and every exemption a reason", () => {
    for (const [name, entry] of Object.entries(REGISTRY)) {
      const meta = operationRegistry.get(name);
      if (!meta) continue;
      if (entry.coveredBy) {
        const target = REGISTRY[entry.coveredBy];
        expect(
          target,
          `${name} is covered by ${entry.coveredBy}, which must be registered`,
        ).toBeDefined();
        expect(
          target?.negative ?? target?.exempt,
          `${entry.coveredBy} needs a test or a reason`,
        ).toBeTruthy();
      } else if (meta.tenantScoped && !entry.exempt) {
        expect(entry.negative, `${name} needs a cross-tenant negative test`).toBeTypeOf("function");
      } else {
        expect(entry.exempt ?? entry.negative, `${name} needs a reason or a test`).toBeTruthy();
      }
    }
  });
});

describe("cross-tenant negative tests", () => {
  const names = Object.keys(REGISTRY).sort();
  it.each(names)(
    "%s",
    async (name) => {
      const entry = REGISTRY[name];
      if (!entry?.negative) return;
      await entry.negative(fixture);
    },
    60_000,
  );
});
