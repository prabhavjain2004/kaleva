// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KitchenFlagView, PreparationTicketView } from "@/modules/orders/client";
import { KitchenFlagControls } from "./kitchen-flag-controls";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(staff)/app/(shell)/kitchen/actions", () => ({
  flagCannotMakeAction: vi.fn(),
  flagTicketDelayAction: vi.fn(),
  recallTicketAction: vi.fn(),
  resolveTicketFlagAction: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function ticket(over: Partial<PreparationTicketView>): PreparationTicketView {
  return {
    id: "t1",
    orderId: "o1",
    orderNumber: 9,
    tableId: "tbl",
    tableLabel: "Table 9",
    stationId: null,
    stationName: "Kitchen",
    stationKey: "kitchen",
    status: "preparing",
    items: [{ id: "i1", itemName: "Paneer Tikka", variantName: "Regular", dietaryMark: "veg", quantity: 1, modifiers: [], note: null }],
    siblingTickets: [],
    orderStatus: "in_preparation",
    isTest: false,
    acceptedAt: null,
    preparingAt: null,
    readyAt: null,
    servedAt: null,
    recalledAt: null,
    recallReason: null,
    createdAt: "2026-11-02T12:00:00.000Z",
    ...over,
  } as PreparationTicketView;
}

const flag = (over: Partial<KitchenFlagView>): KitchenFlagView => ({
  id: "f1",
  kind: "delay",
  ticketId: "t1",
  orderId: "o1",
  orderNumber: 9,
  tableLabel: "Table 9",
  itemName: null,
  reason: "Waiting for ingredients",
  newEstimateMinutes: null,
  soldOutSet: false,
  createdAt: "2026-11-02T12:00:00.000Z",
  ...over,
});

const names = () => screen.queryAllByRole("button").map((b) => b.textContent?.trim());

describe("KitchenFlagControls (issue #79)", () => {
  afterEach(() => cleanup());

  it("offers Recall only on a ready ticket, to someone who may update tickets", () => {
    render(<KitchenFlagControls ticket={ticket({ status: "ready" })} flags={[]} canUpdate canMarkSoldOut={false} canResolve={false} />);
    expect(names()).toContain("Recall");
    cleanup();
    render(<KitchenFlagControls ticket={ticket({ status: "ready" })} flags={[]} canUpdate={false} canMarkSoldOut={false} canResolve={false} />);
    expect(screen.queryByRole("button", { name: /Recall/ })).toBeNull();
  });

  it("offers Running late on an accepted or cooking ticket, and not on a ready one", () => {
    render(<KitchenFlagControls ticket={ticket({ status: "preparing" })} flags={[]} canUpdate canMarkSoldOut={false} canResolve={false} />);
    expect(names()).toContain("Running late");
    expect(names().some((n) => n?.includes("Can't make this"))).toBe(true);
    cleanup();
    render(<KitchenFlagControls ticket={ticket({ status: "ready" })} flags={[]} canUpdate canMarkSoldOut={false} canResolve={false} />);
    expect(names()).not.toContain("Running late");
  });

  it("shows the reason a ticket is running late, in words", () => {
    render(
      <KitchenFlagControls
        ticket={ticket({})}
        flags={[flag({ newEstimateMinutes: 15 })]}
        canUpdate
        canMarkSoldOut={false}
        canResolve={false}
      />,
    );
    expect(screen.getByText(/Running late: Waiting for ingredients, now about 15 min/)).toBeTruthy();
    expect(names()).not.toContain("Running late");
  });

  it("tags a dish that cannot be made as Needs a decision, and lets only a decider mark it decided", () => {
    const cannot = flag({ id: "f2", kind: "cannot_make", itemName: "Paneer Tikka", reason: "Ran out of an ingredient" });
    render(<KitchenFlagControls ticket={ticket({})} flags={[cannot]} canUpdate canMarkSoldOut canResolve />);
    expect(screen.getByText(/Needs a decision: Paneer Tikka cannot be made/)).toBeTruthy();
    expect(names()).toContain("Decided");
    cleanup();
    render(<KitchenFlagControls ticket={ticket({})} flags={[cannot]} canUpdate canMarkSoldOut={false} canResolve={false} />);
    expect(names()).not.toContain("Decided");
  });

  it("says a ticket is back in the kitchen after a recall", () => {
    render(
      <KitchenFlagControls
        ticket={ticket({ status: "preparing", recalledAt: "2026-11-02T12:05:00.000Z", recallReason: "Needs re-making" })}
        flags={[]}
        canUpdate
        canMarkSoldOut={false}
        canResolve={false}
      />,
    );
    expect(screen.getByText(/Back in the kitchen: Needs re-making/)).toBeTruthy();
  });

  it("shows nothing at all to someone who cannot update tickets when there is nothing to say", () => {
    const { container } = render(
      <KitchenFlagControls ticket={ticket({})} flags={[]} canUpdate={false} canMarkSoldOut={false} canResolve={false} />,
    );
    expect(container.textContent).toBe("");
  });
});
