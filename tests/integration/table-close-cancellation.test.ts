import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { businessDate as businessDateAt } from "@/lib/time";
import { bills, getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  cancelOrder,
  confirmAllOrders,
  confirmOrder,
  listTickets,
  manualCloseTableSession,
  markOrderServed,
  placeOrder,
  transitionTicket,
  type TableContext,
} from "@/modules/orders";
import { orders, preparationTickets, tableSessions } from "@/modules/orders/schema";
import { saveOrderingSettings } from "@/modules/outlets";
import { getDailyCloseStatus, getOverviewReport } from "@/modules/reports";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Closing a table and cancelling an order (issues #55 and #56). Every dish costs 200 rupees with 5% GST and 5% service charge,
 * prices before tax, so one dish is a bill of 220 rupees. Order confirmation is on, so a guest's order waits for staff.
 */
const harness = withTestDatabase();

const DISH = 22000;

let T: Tenant;
let item: ItemView;

async function newTable(label: string): Promise<TableContext> {
  const table = await createTable(T.ownerCtx, T.branchId, { label, seats: 4 });
  await getTableQr(T.ownerCtx, table.id);
  return { organizationId: T.orgId, branchId: T.branchId, tableId: table.id, test: false };
}

/** A guest orders one dish. It waits for confirmation. */
async function guestOrders(table: TableContext, participant: string | null = null) {
  const placed = await placeOrder(table, participant, `guest-${randomUUID()}`, {
    cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Table Guest", phone: "9876543210" },
  });
  return placed.order;
}

async function sessionOf(table: TableContext): Promise<string> {
  const [session] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
    tx
      .select({ id: tableSessions.id })
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, table.tableId), eq(tableSessions.isTest, false))),
  );
  if (!session) throw new Error("The table has no session");
  return session.id;
}

async function statusOf(orderId: string): Promise<string> {
  const [row] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
    tx.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)),
  );
  return row?.status ?? "missing";
}

async function ticketsOf(orderId: string) {
  return withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
    tx.select().from(preparationTickets).where(eq(preparationTickets.orderId, orderId)),
  );
}

/** Confirmed, cooked and served, as a table that has eaten. */
async function serve(orderId: string) {
  await confirmOrder(T.ownerCtx, orderId);
  const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.orderId === orderId)!;
  await transitionTicket(T.ownerCtx, ticket.id, "preparing");
  await transitionTicket(T.ownerCtx, ticket.id, "ready");
  await markOrderServed(T.ownerCtx, orderId);
}

async function billRow(billId: string) {
  const [row] = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
    tx.select().from(bills).where(eq(bills.id, billId)),
  );
  return row!;
}

describe("closing a table and cancelling an order", () => {
  it("sets up a restaurant that confirms orders", async () => {
    harness.db();
    T = await makeTenant("tableclose");
    await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5 });
    await saveTaxDetails(T.ownerCtx, {
      gstRegistered: true,
      legalName: "Kaleva Hospitality Pvt Ltd",
      gstin: "27AAPFU0939F1ZV",
    });
    await saveServiceCharge(T.ownerCtx, T.branchId, { enabled: true, ratePercent: 5, taxable: false });
    await saveOrderingSettings(T.ownerCtx, T.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });
    const cat = await createCategory(T.ownerCtx, { name: "Closing" });
    item = await createItem(T.ownerCtx, {
      categoryId: cat.id,
      name: "Crispy Corn",
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      variants: [{ name: "Standard", pricePaise: 20000 }],
    });
    await setCategoryStatus(T.ownerCtx, cat.id, "published");
    await setItemStatus(T.ownerCtx, item.id, "published");
  });

  describe("#55 closing a table", () => {
    it("declines what is waiting, cancels what is cooking, writes off what was served, and reports it", async () => {
      const table = await newTable("W-01");
      const served = await guestOrders(table);
      await serve(served.id);
      const cooking = await guestOrders(table);
      await confirmOrder(T.ownerCtx, cooking.id);
      const cookingTicket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.orderId === cooking.id)!;
      await transitionTicket(T.ownerCtx, cookingTicket.id, "preparing");
      const waiting = await guestOrders(table);
      expect(await statusOf(waiting.id)).toBe("pending_confirmation");

      const sessionId = await sessionOf(table);
      const closed = await manualCloseTableSession(T.ownerCtx, sessionId, "Walked out", "Left without paying");
      expect(closed.status).toBe("closed");
      // Only the dish the guest ate is owed.
      expect(closed.unpaidPaise).toBe(DISH);
      expect(closed.declinedOrders).toBe(1);
      expect(closed.cancelledOrders).toBe(1);

      expect(await statusOf(served.id)).toBe("served");
      expect(await statusOf(cooking.id)).toBe("cancelled");
      expect(await statusOf(waiting.id)).toBe("rejected");
      const [ticket] = await ticketsOf(cooking.id);
      expect(ticket!.status).toBe("cancelled");
      expect(ticket!.isWaste).toBe(true);

      // Nothing can be confirmed or cooked afterwards.
      await expect(confirmOrder(T.ownerCtx, waiting.id)).rejects.toThrow();
      await expect(transitionTicket(T.ownerCtx, cookingTicket.id, "ready")).rejects.toThrow();
      const open = (await listTickets(T.ownerCtx, T.branchId)).filter((t) => t.orderId === cooking.id && t.status !== "cancelled");
      expect(open).toHaveLength(0);

      // The bill is settled with the write-off on it, not left open.
      const bill = await getOrCreateBillForSession(T.ownerCtx, sessionId);
      expect(bill.status).toBe("paid");
      expect(bill.totalPaise).toBe(DISH);
      const row = await billRow(bill.id);
      expect(row.writtenOffPaise).toBe(DISH);
      expect(row.writtenOffReason).toMatch(/Walked out/);
      expect(row.duePaise).toBe(0);
      expect(row.paidPaise).toBe(0);
      expect(row.invoiceNumber).toMatch(/\/\d{5}$/);

      // And the day's report shows it.
      const day = businessDateAt(new Date());
      const dayClose = await getDailyCloseStatus(T.ownerCtx, T.branchId, day);
      expect(dayClose.writtenOffPaise).toBe(DISH);
      const overview = await getOverviewReport(T.ownerCtx, { branchId: T.branchId, from: day, to: day });
      expect(overview.writtenOffPaise).toBe(DISH);
      expect(overview.openBillsCount).toBe(0);
    });

    it("writes off only what is left on a part-paid bill", async () => {
      const table = await newTable("W-02");
      const first = await guestOrders(table);
      await serve(first.id);
      const sessionId = await sessionOf(table);
      const bill = await getOrCreateBillForSession(T.ownerCtx, sessionId);
      await recordPayment(T.ownerCtx, bill.id, {
        method: "cash",
        amountPaise: 10000,
        idempotencyKey: `part-${randomUUID()}`,
      });

      const closed = await manualCloseTableSession(T.ownerCtx, sessionId, "Walked out");
      expect(closed.unpaidPaise).toBe(DISH - 10000);

      const row = await billRow(bill.id);
      expect(row.status).toBe("paid");
      expect(row.paidPaise).toBe(10000);
      expect(row.writtenOffPaise).toBe(DISH - 10000);
      expect(row.duePaise).toBe(0);
    });

    it("writes off nothing when nothing was served", async () => {
      const table = await newTable("W-03");
      const waiting = await guestOrders(table);
      const closed = await manualCloseTableSession(T.ownerCtx, await sessionOf(table), "Guest left before ordering");
      expect(closed.unpaidPaise).toBe(0);
      expect(await statusOf(waiting.id)).toBe("rejected");
    });

    it("does not confirm an order that is left waiting on a closed table, and declines it when everyone is confirmed", async () => {
      // An order left waiting on a table that is already closed, as the old behaviour used to leave it.
      const table = await newTable("W-04");
      const stranded = await guestOrders(table);
      await manualCloseTableSession(T.ownerCtx, await sessionOf(table), "Closing early");
      await withScope({ orgId: T.orgId, userId: T.owner.id, branchIds: "*" }, (tx) =>
        tx.update(orders).set({ status: "pending_confirmation" }).where(eq(orders.id, stranded.id)),
      );

      await expect(confirmOrder(T.ownerCtx, stranded.id)).rejects.toThrow(/closed/i);
      const { confirmedCount } = await confirmAllOrders(T.ownerCtx, T.branchId);
      expect(confirmedCount).toBe(0);
      expect(await statusOf(stranded.id)).toBe("rejected");
    });
  });

  describe("#56 cancelling an order that is on a bill", () => {
    it("takes a cancelled order off a bill nobody has paid yet", async () => {
      const table = await newTable("C-01");
      const a = await guestOrders(table);
      await confirmOrder(T.ownerCtx, a.id);
      const b = await guestOrders(table);
      await confirmOrder(T.ownerCtx, b.id);
      const sessionId = await sessionOf(table);
      const bill = await getOrCreateBillForSession(T.ownerCtx, sessionId);
      expect(bill.totalPaise).toBe(2 * DISH);

      await cancelOrder(T.ownerCtx, b.id, "Kitchen is out of corn");
      // The stored bill is already right, without anyone opening the bill screen.
      expect((await billRow(bill.id)).totalPaise).toBe(DISH);
    });

    it("refuses to cancel an order that is on a bill with a payment, and changes nothing", async () => {
      const table = await newTable("C-02");
      const a = await guestOrders(table);
      await confirmOrder(T.ownerCtx, a.id);
      const b = await guestOrders(table);
      await confirmOrder(T.ownerCtx, b.id);
      const sessionId = await sessionOf(table);
      const bill = await getOrCreateBillForSession(T.ownerCtx, sessionId);
      await recordPayment(T.ownerCtx, bill.id, {
        method: "cash",
        amountPaise: 10000,
        idempotencyKey: `part-${randomUUID()}`,
      });

      await expect(cancelOrder(T.ownerCtx, b.id, "Changed their mind")).rejects.toThrow(/payment/i);

      expect(await statusOf(b.id)).toBe("confirmed");
      for (const ticket of await ticketsOf(b.id)) expect(ticket.status).not.toBe("cancelled");
      const row = await billRow(bill.id);
      expect(row.totalPaise).toBe(2 * DISH);
      expect(row.paidPaise).toBe(10000);
    });

    it("still cancels an order that never reached the bill, even after a payment", async () => {
      const table = await newTable("C-03");
      const a = await guestOrders(table);
      await confirmOrder(T.ownerCtx, a.id);
      // A second order is still waiting for confirmation, so it is not on the bill.
      const waiting = await guestOrders(table);
      expect(await statusOf(waiting.id)).toBe("pending_confirmation");

      const sessionId = await sessionOf(table);
      const bill = await getOrCreateBillForSession(T.ownerCtx, sessionId);
      expect(bill.totalPaise).toBe(DISH);
      await recordPayment(T.ownerCtx, bill.id, {
        method: "cash",
        amountPaise: 10000,
        idempotencyKey: `part-${randomUUID()}`,
      });

      // It is not on the bill, so cancelling it costs the guest nothing.
      await cancelOrder(T.ownerCtx, waiting.id, "Guest is leaving");
      expect(await statusOf(waiting.id)).toBe("cancelled");
      expect((await billRow(bill.id)).totalPaise).toBe(DISH);
    });
  });
});
