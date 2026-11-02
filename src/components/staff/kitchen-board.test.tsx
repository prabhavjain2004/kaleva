// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreparationTicketView } from "@/modules/orders/client";
import { KitchenBoard } from "./kitchen-board";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(staff)/app/(shell)/kitchen/actions", () => ({
  reassignTicketAction: vi.fn(),
  serveOrderAction: vi.fn(),
  transitionTicketAction: vi.fn(),
}));
vi.mock("@/app/(staff)/app/(shell)/orders/actions", () => ({
  cancelOrderAction: vi.fn(),
  declineOrderAction: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const readyTicket: PreparationTicketView = {
  id: "t1",
  orderId: "o1",
  orderNumber: 7,
  tableId: "tbl1",
  tableLabel: "Table 7",
  stationId: null,
  stationName: "Kitchen",
  stationKey: "kitchen",
  status: "ready",
  items: [
    { id: "l1", itemName: "Dal Makhani", variantName: "Regular", dietaryMark: "veg", quantity: 1, modifiers: [], note: null, prepMinutes: null },
  ],
  estimateMinutes: null,
  recalledAt: null,
  recallReason: null,
  siblingTickets: [],
  orderStatus: "ready",
  isTest: false,
  acceptedAt: null,
  preparingAt: null,
  readyAt: "2026-10-27T10:00:00.000Z",
  servedAt: null,
  createdAt: "2026-10-27T10:00:00.000Z",
} as PreparationTicketView;

function show(canUpdate: boolean) {
  render(
    <KitchenBoard
      branchId="branch-1"
      initialTickets={[readyTicket]}
      stations={[]}
      canUpdate={canUpdate}
      canReassign={false}
      canCancel={false}
    />,
  );
}

describe("KitchenBoard Served button (issue #58)", () => {
  afterEach(() => cleanup());

  it("shows Served to someone who can update tickets", () => {
    show(true);
    expect(screen.getByRole("button", { name: /served/i })).toBeTruthy();
  });

  it("hides Served from someone who can only view", () => {
    show(false);
    expect(screen.queryByRole("button", { name: /served/i })).toBeNull();
  });
});
