import { beforeAll, describe, expect, it } from "vitest";
import { confirmOrder, declineOrder, listBranchOrders } from "@/modules/orders";
import { saveOrderingSettings } from "@/modules/outlets";
import { withTestDatabase } from "../support/harness";
import { makeWorld, orderAt, type World } from "../support/world";

/**
 * Issue #35: the Orders tab must show every order placed today with its status, not only the ones waiting for
 * confirmation. Built through the real services, in this file's own schema.
 */
const harness = withTestDatabase();
let w: World;
let other: World;

beforeAll(async () => {
  harness.db();
  w = await makeWorld("board-a");
  other = await makeWorld("board-b");
}, 180_000);

const find = async (orderId: string) =>
  (await listBranchOrders(w.T.ownerCtx, w.T.branchId)).orders.find((o) => o.id === orderId);

describe("the Orders board (issue #35)", () => {
  it("keeps an order on the board with its status as it is confirmed, and counts it for today", async () => {
    const table = await w.newTable("Board-1");
    const placed = await orderAt(w, table);
    expect((await find(placed.order.id))?.status).toBe("pending_confirmation");

    await confirmOrder(w.T.ownerCtx, placed.order.id);
    expect((await find(placed.order.id))?.status).toBe("confirmed");

    const board = await listBranchOrders(w.T.ownerCtx, w.T.branchId);
    expect(board.todayCount).toBeGreaterThanOrEqual(1);
  });

  it("keeps declined orders on the board with the reason", async () => {
    const table = await w.newTable("Board-2");
    const placed = await orderAt(w, table);
    await declineOrder(w.T.ownerCtx, placed.order.id, "Out of stock");
    expect(await find(placed.order.id)).toMatchObject({ status: "rejected", rejectedReason: expect.stringContaining("Out of stock") });
  });

  it("shows every order with automatic confirmation on, and never another restaurant's orders", async () => {
    await saveOrderingSettings(w.T.ownerCtx, w.T.branchId, {
      orderConfirmationRequired: false,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    const table = await w.newTable("Board-3");
    const placed = await orderAt(w, table);
    expect(await find(placed.order.id)).toBeDefined();

    const theirs = await orderAt(other, await other.newTable("Board-X"));
    expect(await find(theirs.order.id)).toBeUndefined();
    await expect(listBranchOrders(other.T.ownerCtx, w.T.branchId)).rejects.toBeDefined();
  });
});
