import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  acknowledgeServiceRequest,
  callWaiter,
  cancelOrder,
  confirmOrder,
  getTableBoard,
  listPendingOrders,
  listServiceRequests,
  listTickets,
  manualCloseTableSession,
  markOrderServed,
  participantTokenFor,
  placeOrder,
  requestBill,
  resolveServiceRequest,
  transferTableSession,
  transitionTicket,
  unlockTableOrdering,
  type TableContext,
} from "@/modules/orders";
import { saveOrderingSettings } from "@/modules/outlets";
import { createStation } from "@/modules/stations";
import { createTable, getTableQr } from "@/modules/tables";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let barStationId: string;
let tikkaItem: ItemView;
let mocktailItem: ItemView;
let table1: TableContext & { token: string };
let table2: TableContext & { token: string };

const key = () => `test-${randomUUID()}`;

async function setupTable(tenant: Tenant, label: string) {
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
  A = await makeTenant("p5-test");

  // Create Bar station and get default kitchen station
  const bar = await createStation(A.ownerCtx, A.branchId, { name: "Bar Counter" });
  barStationId = bar.id;

  const cat = await createCategory(A.ownerCtx, { name: "Phase 5 Dishes" });
  tikkaItem = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "No tax",
    stationKey: "kitchen",
    variants: [{ name: "Regular", pricePaise: 25000 }],
  });
  mocktailItem = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Virgin Mojito",
    dietaryMark: "veg",
    taxRateName: "No tax",
    stationKey: bar.key,
    variants: [{ name: "Regular", pricePaise: 15000 }],
  });

  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  await setItemStatus(A.ownerCtx, tikkaItem.id, "published");
  await setItemStatus(A.ownerCtx, mocktailItem.id, "published");

  table1 = await setupTable(A, "T1");
  table2 = await setupTable(A, "T2");
});

describe("Phase 5 — Kitchen, Confirmation and Service Integration", () => {
  it("routes order lines to stations and synchronizes ticket transitions to order ready", async () => {
    // 1. Ensure staff confirmation is ON
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });

    const guestKey = key();

    // Place an order with 1 kitchen item and 1 bar item
    const placed = await placeOrder(table1, null, guestKey, {
      cart: {
        lines: [
          { itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 2 },
          { itemId: mocktailItem.id, variantId: mocktailItem.variants[0]!.id, quantity: 1 },
        ],
      },
      customer: { name: "Rohit", phone: "9876543210" },
    });

    expect(placed.order.status).toBe("pending_confirmation");

    // Check pending inbox
    const pending = await listPendingOrders(A.ownerCtx, A.branchId);
    const foundPending = pending.find((o) => o.id === placed.order.id);
    expect(foundPending).toBeDefined();
    expect(foundPending?.items.length).toBe(2);

    // 2. Confirm order -> creates tickets
    await confirmOrder(A.ownerCtx, placed.order.id);

    // Verify inbox is now clear of this order
    const pendingAfter = await listPendingOrders(A.ownerCtx, A.branchId);
    expect(pendingAfter.some((o) => o.id === placed.order.id)).toBe(false);

    // Check kitchen tickets
    const allTickets = await listTickets(A.ownerCtx, A.branchId);
    const orderTickets = allTickets.filter((t) => t.orderId === placed.order.id);
    expect(orderTickets.length).toBe(2);

    const kitchenTicket = orderTickets.find((t) => t.stationKey === "kitchen")!;
    const barTicket = orderTickets.find(
      (t) => t.stationKey === barStationId || t.stationId === barStationId,
    )!;
    expect(kitchenTicket).toBeDefined();
    expect(barTicket).toBeDefined();
    expect(kitchenTicket.items[0]?.itemName).toBe("Paneer Tikka");
    expect(barTicket.items[0]?.itemName).toBe("Virgin Mojito");

    // Sibling progress chips are present
    expect(kitchenTicket.siblingTickets.length).toBe(1);

    // 3. Move kitchen ticket: queued -> preparing
    await transitionTicket(A.ownerCtx, kitchenTicket.id, "preparing");
    const updatedKitchen = await listTickets(A.ownerCtx, A.branchId);
    const ticketInPrep = updatedKitchen.find((t) => t.id === kitchenTicket.id)!;
    expect(ticketInPrep.status).toBe("preparing");
    expect(ticketInPrep.orderStatus).toBe("in_preparation");

    // 4. Mark kitchen ticket ready -> order still in_preparation because bar ticket is not ready
    await transitionTicket(A.ownerCtx, kitchenTicket.id, "ready");
    const updatedAfterFirstReady = await listTickets(A.ownerCtx, A.branchId);
    const barTicketStill = updatedAfterFirstReady.find((t) => t.id === barTicket.id)!;
    expect(barTicketStill.orderStatus).toBe("in_preparation");

    // 5. Mark bar ticket ready -> ALL tickets ready -> order status automatically transitions to ready!
    await transitionTicket(A.ownerCtx, barTicket.id, "ready");
    const updatedAfterAllReady = await listTickets(A.ownerCtx, A.branchId);
    const ticketReady = updatedAfterAllReady.find((t) => t.id === barTicket.id)!;
    expect(ticketReady.orderStatus).toBe("ready");

    // 6. Mark order served
    await markOrderServed(A.ownerCtx, placed.order.id);
    const ticketsAfterServed = await listTickets(A.ownerCtx, A.branchId);
    expect(ticketsAfterServed.some((t) => t.orderId === placed.order.id)).toBe(false);
  });

  it("creates tickets immediately on place-order when auto-accept is enabled", async () => {
    // Turn confirmation OFF (auto-accept mode)
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: false,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });

    // A fresh table: the first order at a table waits for staff even with auto-accept (#37), so staff confirm it first.
    const autoTable = await setupTable(A, "T-auto");
    const guestKey = key();
    const first = await placeOrder(autoTable, null, guestKey, {
      cart: {
        lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 1 }],
      },
      customer: { name: "Ananya", phone: "9876543210" },
    });
    expect(first.order.status).toBe("pending_confirmation");
    await confirmOrder(A.ownerCtx, first.order.id);
    const placed = await placeOrder(autoTable, participantTokenFor(guestKey, autoTable.tableId), key(), {
      cart: {
        lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 1 }],
      },
    });

    // Directly confirmed
    expect(placed.order.status).toBe("confirmed");

    // Tickets already exist without manual confirmation
    const tickets = await listTickets(A.ownerCtx, A.branchId);
    const orderTicket = tickets.find((t) => t.orderId === placed.order.id);
    expect(orderTicket).toBeDefined();
    expect(orderTicket?.status).toBe("queued");
  });

  it("handles service requests: waiter calls, duplicate folding, and bill request locking", async () => {
    const guestKey = key();
    const guestToken = participantTokenFor(guestKey, table2.tableId);

    // Place an order to start a session on table 2
    await placeOrder(table2, null, guestKey, {
      cart: {
        lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 1 }],
      },
      customer: { name: "Vikram", phone: "9876543210" },
    });

    // 1. Call waiter
    const call1 = await callWaiter(table2, guestToken);
    expect(call1.folded).toBe(false);

    // Duplicate call folds into same request
    const call2 = await callWaiter(table2, guestToken);
    expect(call2.folded).toBe(true);
    expect(call2.requestId).toBe(call1.requestId);

    const activeRequests = await listServiceRequests(A.ownerCtx, A.branchId);
    expect(activeRequests.some((r) => r.id === call1.requestId)).toBe(true);

    // Acknowledge and resolve
    await acknowledgeServiceRequest(A.ownerCtx, call1.requestId);
    const acked = await listServiceRequests(A.ownerCtx, A.branchId);
    expect(acked.find((r) => r.id === call1.requestId)?.status).toBe("acknowledged");

    await resolveServiceRequest(A.ownerCtx, call1.requestId);
    const resolved = await listServiceRequests(A.ownerCtx, A.branchId);
    expect(resolved.some((r) => r.id === call1.requestId)).toBe(false);

    // 2. Request bill -> moves session to bill_requested
    const billReq = await requestBill(table2, guestToken);
    expect(billReq.folded).toBe(false);

    // Table board shows bill_requested
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const t2Board = board.find((t) => t.tableId === table2.tableId)!;
    expect(t2Board.status).toBe("bill_requested");

    // Placing another order while bill_requested is blocked
    await expect(
      placeOrder(table2, null, key(), {
        cart: {
          lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 1 }],
        },
      }),
    ).rejects.toThrow();

    // 3. Staff unlocks table ordering
    await unlockTableOrdering(A.ownerCtx, t2Board.sessionId!);
    const boardAfterUnlock = await getTableBoard(A.ownerCtx, A.branchId);
    const t2Unlocked = boardAfterUnlock.find((t) => t.tableId === table2.tableId)!;
    expect(t2Unlocked.status).toBe("ordering");
  });

  it("enforces cancellation cutoff: orders.cancel before prep vs wastage after prep", async () => {
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });

    const guestKey = key();
    const placed = await placeOrder(table1, null, guestKey, {
      cart: {
        lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 1 }],
      },
      customer: { name: "Neha", phone: "9876543210" },
    });

    // 1. Cancel while pending_confirmation (before prep) -> not waste
    const cancel1 = await cancelOrder(A.ownerCtx, placed.order.id, "Customer changed mind");
    expect(cancel1.status).toBe("cancelled");
    expect(cancel1.isWaste).toBe(false);

    // 2. Place, confirm, start prep -> cancel should mark as kitchen waste
    const placed2 = await placeOrder(table1, null, key(), {
      cart: {
        lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 1 }],
      },
      customer: { name: "Neha", phone: "9876543210" },
    });
    await confirmOrder(A.ownerCtx, placed2.order.id);
    const tickets = await listTickets(A.ownerCtx, A.branchId);
    const t = tickets.find((tk) => tk.orderId === placed2.order.id)!;
    await transitionTicket(A.ownerCtx, t.id, "preparing");

    const cancel2 = await cancelOrder(A.ownerCtx, placed2.order.id, "Customer left");
    expect(cancel2.status).toBe("cancelled");
    expect(cancel2.isWaste).toBe(true);
  });

  it("transfers active session to a free table and closes with unpaid amount recording", async () => {
    // Setup table 3 & 4
    const table3 = await setupTable(A, "T3");
    const table4 = await setupTable(A, "T4");

    const guestKey = key();
    const poojaOrder = await placeOrder(table3, null, guestKey, {
      cart: {
        lines: [{ itemId: tikkaItem.id, variantId: tikkaItem.variants[0]!.id, quantity: 2 }],
      },
      customer: { name: "Pooja", phone: "9876543210" },
    });
    // The guest ate: the order was confirmed, cooked and served. An order still waiting, or not served, is not owed when a
    // table is closed (it is declined or cancelled), so the unpaid amount below is for food that was served.
    await confirmOrder(A.ownerCtx, poojaOrder.order.id);
    const poojaTicket = (await listTickets(A.ownerCtx, A.branchId)).find(
      (tk) => tk.orderId === poojaOrder.order.id,
    )!;
    await transitionTicket(A.ownerCtx, poojaTicket.id, "preparing");
    await transitionTicket(A.ownerCtx, poojaTicket.id, "ready");
    await markOrderServed(A.ownerCtx, poojaOrder.order.id);

    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const t3Board = board.find((t) => t.tableId === table3.tableId)!;
    expect(t3Board.status).toBe("ordering");
    const sessionId = t3Board.sessionId!;

    // 1. Transfer session from T3 to free table T4
    await transferTableSession(A.ownerCtx, sessionId, table4.tableId);

    const boardAfterTransfer = await getTableBoard(A.ownerCtx, A.branchId);
    const t3After = boardAfterTransfer.find((t) => t.tableId === table3.tableId)!;
    const t4After = boardAfterTransfer.find((t) => t.tableId === table4.tableId)!;
    expect(t3After.status).toBe("free");
    expect(t4After.status).toBe("ordering");
    expect(t4After.sessionId).toBe(sessionId);

    // 2. Manual close table with unpaid amount
    const closed = await manualCloseTableSession(
      A.ownerCtx,
      sessionId,
      "Walked out",
      "No payment received",
    );
    expect(closed.status).toBe("closed");
    expect(closed.unpaidPaise).toBeGreaterThan(0);

    const boardAfterClose = await getTableBoard(A.ownerCtx, A.branchId);
    const t4Closed = boardAfterClose.find((t) => t.tableId === table4.tableId)!;
    expect(t4Closed.status).toBe("free");
  });
});
