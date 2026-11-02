import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { businessDate as businessDateAt } from "@/lib/time";
import { getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  confirmOrder,
  listTickets,
  manualCloseTableSession,
  markOrderServed,
  placeOrder,
  registerUnpaidCloseConsumer,
  transitionTicket,
  type TableContext,
} from "@/modules/orders";
import { notifications, tableSessions } from "@/modules/orders/schema";
import { saveOrderingSettings } from "@/modules/outlets";
import { getOverviewReport, getUnpaidClosuresReport } from "@/modules/reports";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import { getBranchDetails } from "@/modules/tenancy";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Tables closed with money unpaid reach the report and the outlet's alerts (issue #74). Every dish costs 200 rupees with 5% GST and
 * 5% service charge, prices before tax, so one dish is a bill of 220 rupees.
 */
const harness = withTestDatabase();

const DISH = 22000;

let A: Tenant;
let B: Tenant;
let item: ItemView;
let today: string;

async function newTable(tenant: Tenant, label: string): Promise<TableContext> {
  const table = await createTable(tenant.ownerCtx, tenant.branchId, { label, seats: 4 });
  await getTableQr(tenant.ownerCtx, table.id);
  return { organizationId: tenant.orgId, branchId: tenant.branchId, tableId: table.id, test: false };
}

/** A guest orders a dish and it is cooked and served, as a table that has eaten. Returns the table's session. */
async function servedTable(label: string): Promise<string> {
  const table = await newTable(A, label);
  const placed = await placeOrder(table, null, `guest-${randomUUID()}`, {
    cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Table Guest", phone: "9876543210" },
  });
  await confirmOrder(A.ownerCtx, placed.order.id);
  const ticket = (await listTickets(A.ownerCtx, A.branchId)).find((t) => t.orderId === placed.order.id)!;
  await transitionTicket(A.ownerCtx, ticket.id, "preparing");
  await transitionTicket(A.ownerCtx, ticket.id, "ready");
  await markOrderServed(A.ownerCtx, placed.order.id);
  const [session] = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
    tx.select({ id: tableSessions.id }).from(tableSessions).where(eq(tableSessions.tableId, table.tableId)),
  );
  return session!.id;
}

async function alertsFor(sessionId: string) {
  const rows = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
    tx
      .select()
      .from(notifications)
      .where(and(eq(notifications.branchId, A.branchId), eq(notifications.type, "table_closed_unpaid"))),
  );
  return rows.filter((r) => (r.metadata as { tableSessionId?: string }).tableSessionId === sessionId);
}

describe("tables closed with money unpaid (issue #74)", () => {
  it("sets up two restaurants and a dish", async () => {
    harness.db();
    registerUnpaidCloseConsumer();
    A = await makeTenant("unpaid-a");
    B = await makeTenant("unpaid-b");
    await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
    await saveTaxDetails(A.ownerCtx, {
      gstRegistered: true,
      legalName: "Kaleva Hospitality Pvt Ltd",
      gstin: "27AAPFU0939F1ZV",
    });
    await saveServiceCharge(A.ownerCtx, A.branchId, { enabled: true, ratePercent: 5, taxable: false });
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });
    const cat = await createCategory(A.ownerCtx, { name: "Unpaid" });
    item = await createItem(A.ownerCtx, {
      categoryId: cat.id,
      name: "Crispy Corn",
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      variants: [{ name: "Standard", pricePaise: 20000 }],
    });
    await setCategoryStatus(A.ownerCtx, cat.id, "published");
    await setItemStatus(A.ownerCtx, item.id, "published");
    const details = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
      getBranchDetails(tx, A.branchId),
    );
    today = businessDateAt(new Date(), details?.timezone ?? "Asia/Kolkata", details?.businessDayCutoff ?? "04:00");
  });

  it("lists a table closed with money unpaid, with who, why, how much and when, and alerts the outlet once", async () => {
    const sessionId = await servedTable("U-01");
    await manualCloseTableSession(A.ownerCtx, sessionId, "Staff meal", "Chef family");

    const report = await getUnpaidClosuresReport(A.ownerCtx, { branchId: A.branchId, from: today, to: today });
    expect(report.count).toBe(1);
    expect(report.totalPaise).toBe(DISH);
    expect(report.rows[0]).toMatchObject({
      sessionId,
      tableLabel: "U-01",
      reason: "Staff meal",
      note: "Chef family",
      unpaidPaise: DISH,
    });
    expect(report.rows[0]!.closedByName.length).toBeGreaterThan(0);

    await dispatchPendingOutboxEvents(100);
    await dispatchPendingOutboxEvents(100);
    const alerts = await alertsFor(sessionId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.branchId).toBe(A.branchId);
    expect(alerts[0]!.title).toBe("Table closed with money unpaid");
  });

  it("keeps the total apart from sales: it equals the sum of the closed sessions and is not a payment", async () => {
    const report = await getUnpaidClosuresReport(A.ownerCtx, { branchId: A.branchId, from: today, to: today });
    const sessions = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
      tx.select({ unpaid: tableSessions.unpaidPaise }).from(tableSessions).where(eq(tableSessions.status, "closed")),
    );
    expect(report.totalPaise).toBe(sessions.reduce((sum, s) => sum + s.unpaid, 0));
    const overview = await getOverviewReport(A.ownerCtx, { branchId: A.branchId, from: today, to: today });
    expect(overview.collectedPaise).toBe(0);
  });

  it("lists nothing and alerts nobody for a table that was paid in full", async () => {
    const sessionId = await servedTable("U-02");
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);
    await recordPayment(A.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: DISH,
      idempotencyKey: `full-${randomUUID()}`,
    });
    await manualCloseTableSession(A.ownerCtx, sessionId, "Manager approved");

    const report = await getUnpaidClosuresReport(A.ownerCtx, { branchId: A.branchId, from: today, to: today });
    expect(report.rows.some((r) => r.sessionId === sessionId)).toBe(false);
    await dispatchPendingOutboxEvents(100);
    expect(await alertsFor(sessionId)).toHaveLength(0);
  });

  it("refuses another restaurant and a person without report access", async () => {
    await expect(
      getUnpaidClosuresReport(B.ownerCtx, { branchId: A.branchId, from: today, to: today }),
    ).rejects.toThrow();
    const cashier = await A.cashierCtx();
    await expect(
      getUnpaidClosuresReport(cashier, { branchId: A.branchId, from: today, to: today }),
    ).rejects.toThrow();
  });
});
