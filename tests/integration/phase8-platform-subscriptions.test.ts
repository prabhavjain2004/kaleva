import { beforeAll, describe, expect, it } from "vitest";
import { forSystem } from "@/lib/db/scope";
import { createPlatformAdmin } from "@/modules/platform";
import {
  changeSubscriptionPlan,
  evaluateFeatureFlag,
  exportTenantData,
  getFeatureFlags,
  getTenantSubscription,
  getUsageMeters,
  listPlans,
  reactivateTenant,
  recordWebhookEvent,
  requestTenantDeletion,
  cancelTenantDeletion,
  setFeatureFlagOverride,
  suspendTenant,
} from "@/modules/subscriptions";
import { addOutlet } from "@/modules/outlets";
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
  A = await makeTenant("p8", { plan: "starter" });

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
  it("Scenario 1: Default trial initialization and plan catalog", async () => {
    const sub = await getTenantSubscription(A.ownerCtx);
    expect(sub.organizationId).toBe(A.orgId);
    expect(sub.status).toBe("trial");
    expect(sub.planSlug).toBe("starter");
    expect(sub.limits.maxOutlets).toBe(1);
    expect(sub.limits.maxStaff).toBe(5);
    expect(sub.trialEndsAt).not.toBeNull();

    const plans = await listPlans(A.ownerCtx);
    expect(plans.length).toBeGreaterThanOrEqual(3);
    const starter = plans.find((p) => p.slug === "starter");
    const growth = plans.find((p) => p.slug === "growth");
    const enterprise = plans.find((p) => p.slug === "enterprise");

    expect(starter).toBeDefined();
    expect(growth).toBeDefined();
    expect(enterprise).toBeDefined();
    expect(growth?.maxOutlets).toBe(3);
  });

  it("Scenario 2: Hard limit enforcement on outlets & plan upgrade", async () => {
    // Tenant A already has 2 branches from makeTenant fixture (branchId and secondBranchId).
    // On Starter plan, maxOutlets is 1, so adding another outlet must be blocked!
    await expect(addOutlet(A.ownerCtx, { name: "Forbidden Extra Branch" })).rejects.toThrow(
      /Your plan includes 1 outlet\. Upgrade to add another\./,
    );

    // Upgrade to Growth plan (maxOutlets = 3)
    const upgraded = await changeSubscriptionPlan(A.ownerCtx, {
      planSlug: "growth",
      billingCycle: "monthly",
    });
    expect(upgraded.planSlug).toBe("growth");
    expect(upgraded.status).toBe("active");
    expect(upgraded.limits.maxOutlets).toBe(3);

    // Adding outlet now succeeds within the new capacity limit
    const createdOutlet = await addOutlet(A.ownerCtx, { name: "Permitted Growth Branch" });
    expect(createdOutlet.branchId).toBeDefined();
  });

  it("Scenario 3: Usage progress meters calculation", async () => {
    const meters = await getUsageMeters(A.ownerCtx);
    expect(meters.length).toBe(3);

    const outletMeter = meters.find((m) => m.metric === "outlets");
    const staffMeter = meters.find((m) => m.metric === "staff");
    const ordersMeter = meters.find((m) => m.metric === "monthly_orders");

    expect(outletMeter?.current).toBeGreaterThanOrEqual(2);
    expect(staffMeter?.current).toBeGreaterThanOrEqual(1);
    expect(ordersMeter?.current).toBe(0);
    expect(outletMeter?.percentage).toBeGreaterThan(0);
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

    const sub = await getTenantSubscription(A.ownerCtx);
    expect(sub.status).toBe("suspended");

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

    const sub = await getTenantSubscription(A.ownerCtx);
    expect(sub.status).toBe("active");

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
    const sub = await getTenantSubscription(A.ownerCtx);
    expect(sub.status).toBe("active");
  });

  it("Scenario 10: Idempotent webhook processing", async () => {
    // Webhook payloads are written by system work, never by a restaurant or the platform console.
    await forSystem(async (tx) => {
      const eventId = `evt_test_${Date.now()}`;
      const first = await recordWebhookEvent(tx, {
        provider: "razorpay",
        eventId,
        eventType: "subscription.charged",
        payload: JSON.stringify({ event: "subscription.charged", amount: 399900 }),
      });
      expect(first.isDuplicate).toBe(false);

      const second = await recordWebhookEvent(tx, {
        provider: "razorpay",
        eventId,
        eventType: "subscription.charged",
        payload: JSON.stringify({ event: "subscription.charged", amount: 399900 }),
      });
      expect(second.isDuplicate).toBe(true);
    });
  });
});

function resumedCtxTable(t: TableContext & { token: string }): TableContext {
  return t;
}
