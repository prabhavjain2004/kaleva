import { beforeAll, describe, expect, it } from "vitest";
import { forSystem } from "@/lib/db/scope";
import { createPlatformAdmin } from "@/modules/platform";
import {
  evaluateFeatureFlag,
  exportTenantData,
  getFeatureFlags,
  getBillingOverview,
  listCatalog,
  reactivateTenant,
  recordWebhookEvent,
  requestTenantDeletion,
  cancelTenantDeletion,
  setFeatureFlagOverride,
  suspendTenant,
} from "@/modules/subscriptions";
import { addOutlet } from "@/modules/outlets";
import { readOrganization } from "@/modules/tenancy";
import { createCategory, createItem, setCategoryStatus, setItemStatus } from "@/modules/menu";
import { addTaxRate } from "@/modules/taxes";
import { createTable, getTableQr } from "@/modules/tables";
import { confirmOrder, getTableBoard, placeOrder, type TableContext } from "@/modules/orders";
import { getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import { unzipSync, strFromU8 } from "fflate";
import { getExportDownload, issueExportDownloadToken, listExports, runExportJobs } from "@/modules/exports";
import { registerTenantDataExportBuilder } from "@/modules/subscriptions";
import { withTestDatabase } from "../support/harness";
import { makeTenant, uniqueEmail, PASSWORD, type Tenant } from "../support/fixtures";

const harness = withTestDatabase();
let A: Tenant;
let superAdmin: { id: string; email: string };
let itemId: string;
let variantId: string;

async function setupTable(
  tenant: Tenant,
  label: string,
): Promise<TableContext & { token: string }> {
  const table = await createTable(tenant.ownerCtx, tenant.branchId, { label, seats: 4 });
  const qr = await getTableQr(tenant.ownerCtx, table.id);
  const token = qr.url.split("/t/")[1] as string;
  return {
    organizationId: tenant.orgId,
    branchId: tenant.branchId,
    tableId: table.id,
    test: false,
    token,
  };
}

beforeAll(async () => {
  harness.db();
  A = await makeTenant("p8");

  const adminEmail = uniqueEmail("super-p8");
  const createdAdmin = await createPlatformAdmin({
    email: adminEmail,
    name: "Super Platform Admin",
    password: PASSWORD,
  });
  superAdmin = { id: createdAdmin.id, email: adminEmail };

  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });

  const cat = await createCategory(A.ownerCtx, { name: "P8 Starters" });
  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  const item = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 25000 }],
  });
  await setItemStatus(A.ownerCtx, item.id, "published");
  itemId = item.id;
  variantId = item.variants[0]!.id;
});

describe("Phase 8 — Platform Admin, Plans & Subscriptions", () => {
  it("Scenario 1: A new restaurant gets a trial on every outlet, and the catalogue is in the database", async () => {
    const overview = await getBillingOverview(A.ownerCtx);
    expect(overview.outlets.length).toBeGreaterThanOrEqual(2);
    for (const o of overview.outlets) {
      expect(o.mode).toBe("full");
      expect(o.core?.state).toBe("trial");
      expect(o.addons.find((x) => x.slug === "inventory")?.state).toBe("trial");
      const days = (o.core!.endsAt!.getTime() - Date.now()) / (24 * 3600 * 1000);
      expect(days).toBeGreaterThan(13);
      expect(days).toBeLessThanOrEqual(14.01);
    }
    const catalog = await listCatalog();
    const pos = catalog.find((p) => p.slug === "kaleva-pos");
    expect(pos?.kind).toBe("core");
    expect(pos?.prices.find((p) => p.durationDays === 30)?.pricePaise).toBe(49900);
    expect(catalog.find((p) => p.slug === "inventory")?.prices.find((p) => p.durationDays === 30)?.pricePaise).toBe(9900);
    expect(catalog.find((p) => p.slug === "crm")?.sellable).toBe(false);
  });

  it("Scenario 2: Outlets are not capped, and a new outlet shares the restaurant trial instead of restarting it", async () => {
    const first = await getBillingOverview(A.ownerCtx);
    for (const name of ["Extra One", "Extra Two", "Extra Three"]) {
      const created = await addOutlet(A.ownerCtx, { name });
      expect(created.branchId).toBeDefined();
    }
    const after = await getBillingOverview(A.ownerCtx);
    expect(after.outlets.length).toBe(first.outlets.length + 3);
    const ends = after.outlets.map((o) => o.core!.endsAt!.getTime());
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(2000);
  });

  it("Scenario 3: Nothing about staff, orders or tables is metered", async () => {
    const overview = await getBillingOverview(A.ownerCtx);
    expect(Object.keys(overview)).not.toContain("meters");
    expect(JSON.stringify(overview.products)).not.toMatch(/maxStaff|maxMonthlyOrders|maxOutlets/);
  });

  it("Scenario 4: Platform tenant suspension requires exact typed confirmation", async () => {
    // 1. Establish an active in-flight table session while still active
    const activeTable = await setupTable(A, "InFlight-1");
    const placed = await placeOrder(activeTable, null, `device-inflight-${Date.now()}`, {
      cart: { lines: [{ itemId, variantId, quantity: 2 }] },
      customer: { name: "Active Customer", phone: "9876543210" },
    });
    expect(placed.order.id).toBeDefined();

    // Wrong restaurant name is refused
    await expect(
      suspendTenant(superAdmin.id, A.orgId, {
        reason: "Cross-tenant billing dispute audit",
        confirmedName: "Wrong Name",
      }),
    ).rejects.toThrow(/Type the exact restaurant name/);

    // Exact restaurant name succeeds
    await suspendTenant(superAdmin.id, A.orgId, {
      reason: "Account paused for non-payment dunning audit",
      confirmedName: "Restaurant p8",
    });

    expect((await readOrganization(A.ownerCtx))?.status).toBe("suspended");

    // 2. Scenario 5 checks: New sessions blocked, but active table session completes
    const brandNewTable = await setupTable(A, "Blocked-1");
    await expect(
      placeOrder(brandNewTable, null, `device-blocked-${Date.now()}`, {
        cart: { lines: [{ itemId, variantId, quantity: 1 }] },
        customer: { name: "Blocked Customer", phone: "9876543210" },
      }),
    ).rejects.toThrow(/Online ordering is paused for this restaurant/);

    // The active table session that was already open CAN STILL BE SERVED, BILLED, AND CLOSED!
    await confirmOrder(A.ownerCtx, placed.order.id);
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const boardEntry = board.find((t) => t.tableId === activeTable.tableId);
    expect(boardEntry?.sessionId).toBeDefined();

    const bill = await getOrCreateBillForSession(A.ownerCtx, boardEntry!.sessionId!);
    expect(bill.duePaise).toBe(52500);

    const payment = await recordPayment(A.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: bill.duePaise,
      idempotencyKey: `pay-suspended-${Date.now()}`,
    });
    expect(payment.sessionClosed).toBe(true);
    // Verification: Active money is never stranded!
  });

  it("Scenario 6: Super admin reactivation restores full operations", async () => {
    await reactivateTenant(superAdmin.id, A.orgId, {
      reason: "Payment verified by finance department",
    });

    expect((await readOrganization(A.ownerCtx))?.status).toBe("active");

    // New table sessions can now be started freely again
    const resumedTable = await setupTable(A, "Resumed-1");

    const placed = await placeOrder(
      resumedCtxTable(resumedTable),
      null,
      `device-resumed-${Date.now()}`,
      {
        cart: { lines: [{ itemId, variantId, quantity: 1 }] },
        customer: { name: "Resumed Customer", phone: "9876543210" },
      },
    );
    expect(placed.order.id).toBeDefined();
  });

  it("Scenario 7: Feature flags and per-tenant overrides", async () => {
    // Global default for phone OTP verification is false
    const initialFlag = await evaluateFeatureFlag(A.ownerCtx, "customer_phone_verification");
    expect(initialFlag).toBe(false);

    // Platform admin sets override for Tenant A
    await setFeatureFlagOverride(superAdmin.id, A.orgId, "customer_phone_verification", true);

    const overriddenFlag = await evaluateFeatureFlag(A.ownerCtx, "customer_phone_verification");
    expect(overriddenFlag).toBe(true);

    const allFlags = await getFeatureFlags(A.ownerCtx);
    const otpFlag = allFlags.find((f) => f.key === "customer_phone_verification");
    expect(otpFlag?.effectiveValue).toBe(true);
    expect(otpFlag?.hasOverride).toBe(true);
  });

  it("Scenario 8: Full restaurant data export is built by a job and downloaded as a zip", async () => {
    registerTenantDataExportBuilder();
    const { exportId } = await exportTenantData(A.ownerCtx);
    const run = await runExportJobs();
    expect(run.ready).toBeGreaterThanOrEqual(1);
    const mine = await listExports(A.ownerCtx);
    expect(mine.find((e) => e.id === exportId)?.status).toBe("ready");

    const file = await getExportDownload(A.ownerCtx, issueExportDownloadToken(exportId, A.orgId));
    expect(file.contentType).toBe("application/zip");
    const files = unzipSync(new Uint8Array(file.bytes));
    expect(Object.keys(files).sort()).toEqual(
      expect.arrayContaining(["restaurant.json", "bills.csv", "payments.csv", "menu_items.csv", "orders.csv"]),
    );
    const summary = JSON.parse(strFromU8(files["restaurant.json"]!)) as {
      version: string;
      organization: { id: string };
      billsCount: number;
      ordersCount: number;
    };
    expect(summary.version).toBe("2.0");
    expect(summary.organization.id).toBe(A.orgId);
    expect(summary.billsCount).toBeGreaterThanOrEqual(1);
    expect(summary.ordersCount).toBeGreaterThanOrEqual(1);
    expect(strFromU8(files["payments.csv"]!)).toContain("Business date");

    // A restaurant Admin of another restaurant cannot use the link.
    const other = await makeTenant("p8-other");
    await expect(getExportDownload(other.ownerCtx, issueExportDownloadToken(exportId, A.orgId))).rejects.toMatchObject({ code: "not_found" });
  });

  it("Scenario 9: Tenant deletion grace period and cancellation", async () => {
    // Request deletion with grace period
    const req = await requestTenantDeletion(A.ownerCtx, {
      reason: "Closing business location permanently",
      confirmedName: "Restaurant p8",
    });
    expect(req.scheduledFor.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);

    // Cancel deletion request
    await cancelTenantDeletion(A.ownerCtx);
    expect((await readOrganization(A.ownerCtx))?.status).toBe("active");
  });

  it("Scenario 10: Idempotent webhook processing", async () => {
    // Webhook payloads are written by system work, never by a restaurant or the platform console.
    await forSystem(async (tx) => {
      const eventId = `evt_test_${Date.now()}`;
      const first = await recordWebhookEvent(tx, {
        provider: "razorpay",
        eventId,
        eventType: "payment.succeeded",
        payload: JSON.stringify({ event: "payment.succeeded", amount: 49900 }),
      });
      expect(first.isDuplicate).toBe(false);

      const second = await recordWebhookEvent(tx, {
        provider: "razorpay",
        eventId,
        eventType: "payment.succeeded",
        payload: JSON.stringify({ event: "payment.succeeded", amount: 49900 }),
      });
      expect(second.isDuplicate).toBe(true);
    });
  });
});

function resumedCtxTable(t: TableContext & { token: string }): TableContext {
  return t;
}
