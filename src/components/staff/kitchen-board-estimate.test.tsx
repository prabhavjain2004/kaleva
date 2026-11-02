// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const STARTED = new Date("2026-11-02T12:00:00.000Z");
const at = (minutes: number) => new Date(STARTED.getTime() + minutes * 60_000);

function ticket(over: Partial<PreparationTicketView>): PreparationTicketView {
  return {
    id: "t1",
    orderId: "o1",
    orderNumber: 12,
    tableId: "tbl1",
    tableLabel: "Table 12",
    stationId: null,
    stationName: "Kitchen",
    stationKey: "kitchen",
    status: "preparing",
    items: [
      {
        id: "l1",
        itemName: "Dal Makhani",
        variantName: "Regular",
        dietaryMark: "veg",
        quantity: 1,
        modifiers: [],
        note: null,
        prepMinutes: 12,
      },
    ],
    estimateMinutes: 12,
    siblingTickets: [],
    orderStatus: "in_preparation",
    isTest: false,
    acceptedAt: STARTED.toISOString(),
    preparingAt: STARTED.toISOString(),
    readyAt: null,
    servedAt: null,
    recalledAt: null,
    recallReason: null,
    createdAt: STARTED.toISOString(),
    ...over,
  };
}

function show(t: PreparationTicketView) {
  render(
    <KitchenBoard branchId="branch-1" initialTickets={[t]} stations={[]} canUpdate canReassign={false} canCancel={false} />,
  );
}

describe("KitchenBoard estimates and Late (issue #78)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("shows the dish's usual minutes on its line", () => {
    vi.setSystemTime(at(1));
    show(ticket({}));
    expect(screen.getByText("About 12 min")).toBeTruthy();
  });

  it("does not mark a ticket Late before its estimate, even past the old fifteen minutes", () => {
    vi.setSystemTime(at(11));
    show(ticket({ estimateMinutes: 25, items: [{ ...ticket({}).items[0]!, prepMinutes: 25 }] }));
    expect(screen.queryByText("Late")).toBeNull();
    cleanup();
    vi.setSystemTime(at(20));
    show(ticket({ estimateMinutes: 25, items: [{ ...ticket({}).items[0]!, prepMinutes: 25 }] }));
    expect(screen.queryByText("Late")).toBeNull();
  });

  it("marks a ticket Late, in words, once it is past its estimate", () => {
    vi.setSystemTime(at(13));
    show(ticket({}));
    expect(screen.getByText("Late")).toBeTruthy();
  });

  it("keeps the old fifteen-minute yardstick for a ticket whose dishes have no time", () => {
    vi.setSystemTime(at(10));
    show(ticket({ estimateMinutes: null, items: [{ ...ticket({}).items[0]!, prepMinutes: null }] }));
    expect(screen.queryByText("Late")).toBeNull();
    expect(screen.queryByText(/About \d+ min/)).toBeNull();
    cleanup();
    vi.setSystemTime(at(16));
    show(ticket({ estimateMinutes: null, items: [{ ...ticket({}).items[0]!, prepMinutes: null }] }));
    expect(screen.getByText("Late")).toBeTruthy();
  });
});
