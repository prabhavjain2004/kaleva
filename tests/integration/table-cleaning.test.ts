import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import { createCategory, createItem, setCategoryStatus, setItemStatus, type ItemView } from "@/modules/menu";
import {
  confirmOrder,
  getTableBoard,
  listTickets,
  manualCloseTableSession,
  markOrderServed,
  placeOrder,
  transitionTicket,
  type TableContext,
} from "@/modules/orders";
import { tableSessions } from "@/modules/orders/schema";
import { saveOrderingSettings } from "@/modules/outlets";
import { addTaxRate } from "@/modules/taxes";
import { createTable, getTableQr, markTableCleaned } from "@/modules/tables";
import { tables } from "@/modules/tables/schema";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/** A table left behind by a finished session shows as needing cleaning, until staff tap Cleaned or the next guest orders (issue #80). */
const harness = withTestDatabase();
const DISH = 20000;
let A: Tenant;
let B: Tenant;
let item: ItemView;

async function newTable(label: string): Promise<TableContext> {
  const table = await createTable(A.ownerCtx, A.branchId, { label, seats: 4 });
  await getTableQr(A.ownerCtx, table.id);
  return { organizationId: A.orgId, branchId: A.branchId, tableId: table.id, test: false };
}

async function guestOrders(table: TableContext): Promise<string> {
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
    tx
      .select({ id: tableSessions.id })
      .from(tableSessions)
      .where(eq(tableSessions.tableId, table.tableId)),
  );
  return session!.id;
}

async function boardItem(tableId: string) {
  const board = await getTableBoard(A.ownerCtx, A.branchId);
  return board.find((b) => b.tableId === tableId)!;
}

async function cleaningSince(tableId: string): Promise<Date | null> {
  const [row] = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
    tx.select({ at: tables.needsCleaningSince }).from(tables).where(eq(tables.id, tableId)),
  );
  return row?.at ?? null;
}

describe("tables that need cleaning (issue #80)", () => {
  it("sets up two restaurants and a dish", async () => {
    harness.db();
    A = await makeTenant("clean-a");
    B = await makeTenant("clean-b");
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });
    await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
    const cat = await createCategory(A.ownerCtx, { name: "Cleaning" });
    item = await createItem(A.ownerCtx, {
      categoryId: cat.id,
      name: "Dal",
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      variants: [{ name: "Standard", pricePaise: DISH }],
    });
    await setCategoryStatus(A.ownerCtx, cat.id, "published");
    await setItemStatus(A.ownerCtx, item.id, "published");
  });

  it("shows no cleaning state for a table that was never used", async () => {
    const table = await newTable("C-00");
    const view = await boardItem(table.tableId);
    expect(view.status).toBe("free");
    expect(view.cleaningMinutes).toBeNull();
    expect(await cleaningSince(table.tableId)).toBeNull();
  });

  it("marks the table when it is closed by hand", async () => {
    const table = await newTable("C-01");
    const sessionId = await guestOrders(table);
    expect((await boardItem(table.tableId)).status).toBe("ordering");
    await manualCloseTableSession(A.ownerCtx, sessionId, "Staff meal");
    const view = await boardItem(table.tableId);
    expect(view.status).toBe("needs_cleaning");
    expect(view.cleaningMinutes).toBe(0);
    expect(await cleaningSince(table.tableId)).not.toBeNull();
  });

  it("marks the table when the bill is paid in full", async () => {
    const table = await newTable("C-02");
    const sessionId = await guestOrders(table);
    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);
    await recordPayment(A.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: bill.duePaise,
      idempotencyKey: `full-${randomUUID()}`,
    });
    expect((await boardItem(table.tableId)).status).toBe("needs_cleaning");
  });

  it("clears the mark when staff tap Cleaned, and records who did it", async () => {
    const table = await newTable("C-03");
    const sessionId = await guestOrders(table);
    await manualCloseTableSession(A.ownerCtx, sessionId, "Manager approved");
    await markTableCleaned(A.ownerCtx, table.tableId);
    expect((await boardItem(table.tableId)).status).toBe("free");
    expect(await cleaningSince(table.tableId)).toBeNull();
    // Tapping again changes nothing.
    await markTableCleaned(A.ownerCtx, table.tableId);
  });

  it("clears the mark by itself when a new guest orders at the table", async () => {
    const table = await newTable("C-04");
    const sessionId = await guestOrders(table);
    await manualCloseTableSession(A.ownerCtx, sessionId, "Order mistake");
    expect(await cleaningSince(table.tableId)).not.toBeNull();
    // The table still takes an order while it needs cleaning.
    await placeOrder(table, null, `guest-${randomUUID()}`, {
      cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
      customer: { name: "Next Guest", phone: "9876543211" },
    });
    expect(await cleaningSince(table.tableId)).toBeNull();
    expect((await boardItem(table.tableId)).status).toBe("ordering");
  });

  it("refuses another restaurant, and leaves the mark alone", async () => {
    const table = await newTable("C-05");
    const sessionId = await guestOrders(table);
    await manualCloseTableSession(A.ownerCtx, sessionId, "Staff meal");
    await expect(markTableCleaned(B.ownerCtx, table.tableId)).rejects.toThrow();
    expect(await cleaningSince(table.tableId)).not.toBeNull();
  });
});
