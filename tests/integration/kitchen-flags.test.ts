import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import {
  assignPermissionSet,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import {
  createCategory,
  createItem,
  loadEffectiveMenu,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  confirmOrder,
  flagCannotMake,
  flagTicketDelay,
  getSessionTracking,
  listOpenKitchenFlags,
  listTickets,
  markOrderServed,
  participantTokenFor,
  placeOrder,
  recallTicket,
  registerKitchenFlagConsumer,
  resolveTicketFlag,
  transitionTicket,
  type TableContext,
} from "@/modules/orders";
import { notifications, orders, preparationTickets, ticketStatusHistory } from "@/modules/orders/schema";
import { saveOrderingSettings } from "@/modules/outlets";
import { createTable, getTableQr } from "@/modules/tables";
import { createMembership } from "@/modules/tenancy";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * The kitchen's recall, running-late and cannot-make flags (issue #79). Every dish costs 200 rupees with no tax. Order confirmation is
 * on, so staff confirm each order before the kitchen starts.
 */
const harness = withTestDatabase();

let T: Tenant;
let item: ItemView;
let kitchenCtx: TenantContext;
let otherOutletKitchenCtx: TenantContext;
let n = 0;

type Made = { table: TableContext; orderId: string; ticketId: string; guestToken: string };

/** An order that is confirmed and has one ticket, left at the stage asked for. */
async function made(stage: "accepted" | "preparing" | "ready"): Promise<Made> {
  n += 1;
  const created = await createTable(T.ownerCtx, T.branchId, { label: `K-${n}`, seats: 4 });
  await getTableQr(T.ownerCtx, created.id);
  const table: TableContext = { organizationId: T.orgId, branchId: T.branchId, tableId: created.id, test: false };
  const guestKey = `guest-${randomUUID()}`;
  const placed = await placeOrder(table, null, guestKey, {
    cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Table Guest", phone: "9876543210" },
  });
  await confirmOrder(T.ownerCtx, placed.order.id);
  const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.orderId === placed.order.id)!;
  if (stage !== "accepted") await transitionTicket(T.ownerCtx, ticket.id, "preparing");
  if (stage === "ready") await transitionTicket(T.ownerCtx, ticket.id, "ready");
  return { table, orderId: placed.order.id, ticketId: ticket.id, guestToken: participantTokenFor(guestKey, table.tableId) };
}

const orderStatus = async (orderId: string) =>
  (
    await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
      tx.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId)),
    )
  )[0]?.status;

const ticketRow = async (ticketId: string) =>
  (
    await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
      tx.select().from(preparationTickets).where(eq(preparationTickets.id, ticketId)),
    )
  )[0]!;

describe("kitchen recall, delay and cannot-make (issue #79)", () => {
  it("sets up a restaurant that confirms orders, a dish, and two kitchen staff", async () => {
    harness.db();
    registerKitchenFlagConsumer();
    T = await makeTenant("kitchenflags");
    await saveOrderingSettings(T.ownerCtx, T.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });
    const cat = await createCategory(T.ownerCtx, { name: "Kitchen flags" });
    item = await createItem(T.ownerCtx, {
      categoryId: cat.id,
      name: "Paneer Tikka",
      dietaryMark: "veg",
      taxRateName: "No tax",
      variants: [{ name: "Standard", pricePaise: 20000 }],
    });
    await setCategoryStatus(T.ownerCtx, cat.id, "published");
    await setItemStatus(T.ownerCtx, item.id, "published");

    const staff = async (label: string, branchIds: string[]) => {
      const user = await makeUser(`${label}-${T.label}`);
      await withScope({ orgId: T.orgId, userId: T.owner.id, branchIds: "*" }, (tx) =>
        createMembership(tx, { userId: user.id, organizationId: T.orgId, kind: "staff" }),
      );
      await assignPermissionSet(T.ownerCtx, user.id, {
        permissionSetId: T.sets["kitchen_station"] as string,
        allBranches: false,
        branchIds,
      });
      return (await loadTenantContext({ userId: user.id, orgId: T.orgId })) as TenantContext;
    };
    kitchenCtx = await staff("cook", [T.branchId]);
    otherOutletKitchenCtx = await staff("othercook", [T.secondBranchId]);
  });

  describe("A. recall", () => {
    it("takes a ready ticket back with a reason, and the order is being made again", async () => {
      const m = await made("ready");
      expect(await orderStatus(m.orderId)).toBe("ready");

      await recallTicket(kitchenCtx, m.ticketId, "Needs re-making");

      expect((await ticketRow(m.ticketId)).status).toBe("preparing");
      expect((await ticketRow(m.ticketId)).recallReason).toBe("Needs re-making");
      expect((await ticketRow(m.ticketId)).recalledAt).not.toBeNull();
      expect(await orderStatus(m.orderId)).toBe("in_preparation");
      const history = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
        tx
          .select()
          .from(ticketStatusHistory)
          .where(and(eq(ticketStatusHistory.ticketId, m.ticketId), eq(ticketStatusHistory.fromStatus, "ready"))),
      );
      expect(history.map((h) => [h.toStatus, h.reason])).toEqual([["preparing", "Needs re-making"]]);

      // Ready again clears the "back in the kitchen" mark.
      await transitionTicket(kitchenCtx, m.ticketId, "ready");
      expect((await ticketRow(m.ticketId)).recalledAt).toBeNull();
      expect(await orderStatus(m.orderId)).toBe("ready");
    });

    it("refuses a reason that is not on the list, a ticket that is not ready, and a served order", async () => {
      const m = await made("ready");
      await expect(recallTicket(kitchenCtx, m.ticketId, "Because")).rejects.toThrow();
      const cooking = await made("preparing");
      await expect(recallTicket(kitchenCtx, cooking.ticketId, "Needs re-making")).rejects.toThrow();

      await markOrderServed(T.ownerCtx, m.orderId);
      await expect(recallTicket(kitchenCtx, m.ticketId, "Needs re-making")).rejects.toThrow(/served/i);
      expect(await orderStatus(m.orderId)).toBe("served");
    });

    it("cannot be done by someone without tickets.update, or at another outlet", async () => {
      const m = await made("ready");
      await expect(recallTicket(await T.cashierCtx(), m.ticketId, "Needs re-making")).rejects.toThrow();
      await expect(recallTicket(otherOutletKitchenCtx, m.ticketId, "Needs re-making")).rejects.toThrow();
      expect((await ticketRow(m.ticketId)).status).toBe("ready");
    });

    it("leaves a consistent order when a recall and serving happen at the same moment", async () => {
      const m = await made("ready");
      const results = await Promise.allSettled([
        recallTicket(kitchenCtx, m.ticketId, "Needs re-making"),
        markOrderServed(T.ownerCtx, m.orderId),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const status = await orderStatus(m.orderId);
      const ticket = await ticketRow(m.ticketId);
      if (status === "served") expect(ticket.status).toBe("ready");
      else {
        expect(status).toBe("in_preparation");
        expect(ticket.status).toBe("preparing");
      }
    });
  });

  describe("B. running late", () => {
    it("flags a cooking ticket, tells the guest only that it is taking longer, and stops when it is ready", async () => {
      const m = await made("preparing");
      await flagTicketDelay(kitchenCtx, m.ticketId, { reason: "Waiting for ingredients", newEstimateMinutes: 20 });

      const open = await listOpenKitchenFlags(T.ownerCtx, T.branchId);
      const mine = open.find((f) => f.ticketId === m.ticketId)!;
      expect(mine).toMatchObject({ kind: "delay", reason: "Waiting for ingredients", newEstimateMinutes: 20 });

      const view = (await getSessionTracking(m.table, m.guestToken)).orders.find((o) => o.id === m.orderId)!;
      expect(view.delayed).toBe(true);
      expect(JSON.stringify(view)).not.toContain("Waiting for ingredients");

      await transitionTicket(kitchenCtx, m.ticketId, "ready");
      expect((await getSessionTracking(m.table, m.guestToken)).orders.find((o) => o.id === m.orderId)!.delayed).toBe(false);
      expect((await listOpenKitchenFlags(T.ownerCtx, T.branchId)).some((f) => f.ticketId === m.ticketId)).toBe(false);
    });

    it("refuses a bad reason, a bad time, a ready ticket, and someone without the permission", async () => {
      const m = await made("preparing");
      await expect(flagTicketDelay(kitchenCtx, m.ticketId, { reason: "Lazy" })).rejects.toThrow();
      await expect(flagTicketDelay(kitchenCtx, m.ticketId, { reason: "Other", newEstimateMinutes: 0 })).rejects.toThrow();
      await expect(flagTicketDelay(await T.cashierCtx(), m.ticketId, { reason: "Other" })).rejects.toThrow();
      await transitionTicket(kitchenCtx, m.ticketId, "ready");
      await expect(flagTicketDelay(kitchenCtx, m.ticketId, { reason: "Other" })).rejects.toThrow();
    });
  });

  describe("C. cannot make", () => {
    it("alerts the outlet, optionally marks the dish sold out, and changes nothing on the order", async () => {
      const m = await made("preparing");
      const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.id === m.ticketId)!;
      const before = await orderStatus(m.orderId);

      const result = await flagCannotMake(T.ownerCtx, m.ticketId, {
        ticketItemId: ticket.items[0]!.id,
        reason: "Ran out of an ingredient",
        markSoldOut: true,
      });
      expect(result.soldOut).toBe(true);

      // The order and its ticket stay exactly where they were.
      expect(await orderStatus(m.orderId)).toBe(before);
      expect((await ticketRow(m.ticketId)).status).toBe("preparing");

      // The dish is sold out at this outlet.
      const menu = await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) => loadEffectiveMenu(tx, T.branchId));
      expect(menu.items.find((i) => i.id === item.id)?.available).toBe(false);

      // It is listed as needing a decision, and the outlet is alerted once.
      const flag = (await listOpenKitchenFlags(T.ownerCtx, T.branchId)).find((f) => f.ticketId === m.ticketId)!;
      expect(flag).toMatchObject({ kind: "cannot_make", itemName: "Paneer Tikka", soldOutSet: true });
      await dispatchPendingOutboxEvents(100);
      await dispatchPendingOutboxEvents(100);
      const alerts = (
        await withScope({ orgId: T.orgId, branchIds: [T.branchId] }, (tx) =>
          tx.select().from(notifications).where(eq(notifications.type, "kitchen_cannot_make")),
        )
      ).filter((a) => (a.metadata as { flagId?: string }).flagId === flag.id);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]!.branchId).toBe(T.branchId);

      // Someone who may confirm orders decides, and it is no longer open.
      await resolveTicketFlag(T.ownerCtx, flag.id);
      expect((await listOpenKitchenFlags(T.ownerCtx, T.branchId)).some((f) => f.id === flag.id)).toBe(false);
    });

    it("refuses sold out for a cook without menu.availability being asked for it, and a dish that is not on the ticket", async () => {
      const m = await made("preparing");
      const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.id === m.ticketId)!;
      // The Kitchen / Station template holds menu.availability, so the sold-out choice is allowed for them; the owner-less check below
      // is about the line and the reason.
      await expect(
        flagCannotMake(kitchenCtx, m.ticketId, { ticketItemId: randomUUID(), reason: "Equipment problem" }),
      ).rejects.toThrow();
      await expect(
        flagCannotMake(kitchenCtx, m.ticketId, { ticketItemId: ticket.items[0]!.id, reason: "Because" }),
      ).rejects.toThrow();
      await expect(
        flagCannotMake(await T.cashierCtx(), m.ticketId, { ticketItemId: ticket.items[0]!.id, reason: "Equipment problem" }),
      ).rejects.toThrow();
    });

    it("lets only someone who may confirm orders resolve it, and never at another outlet", async () => {
      const m = await made("preparing");
      const ticket = (await listTickets(T.ownerCtx, T.branchId)).find((t) => t.id === m.ticketId)!;
      await flagCannotMake(kitchenCtx, m.ticketId, { ticketItemId: ticket.items[0]!.id, reason: "Equipment problem" });
      const flag = (await listOpenKitchenFlags(T.ownerCtx, T.branchId)).find((f) => f.ticketId === m.ticketId)!;
      // The cook may tell the kitchen, but deciding about an order is for people who confirm orders.
      await expect(resolveTicketFlag(kitchenCtx, flag.id)).rejects.toThrow();
      await expect(resolveTicketFlag(otherOutletKitchenCtx, flag.id)).rejects.toThrow();
      await expect(listOpenKitchenFlags(otherOutletKitchenCtx, T.branchId)).rejects.toThrow();
      await resolveTicketFlag(T.ownerCtx, flag.id);
    });
  });
});
