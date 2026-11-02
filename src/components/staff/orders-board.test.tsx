// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardOrderView } from "@/modules/orders/client";
import { OrdersBoard } from "./orders-board";

const refresh = vi.fn();
const confirmOrderAction = vi.fn(async () => ({ status: "ok" }));
const markOrderServedAction = vi.fn(async () => ({ status: "ok" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/app/(staff)/app/(shell)/orders/actions", () => ({
  cancelOrderAction: vi.fn(),
  confirmAllOrdersAction: vi.fn(),
  confirmOrderAction: (...args: unknown[]) =>
    (confirmOrderAction as (...a: unknown[]) => unknown)(...args),
  declineOrderAction: vi.fn(),
  editAndConfirmOrderAction: vi.fn(),
  markOrderServedAction: (...args: unknown[]) =>
    (markOrderServedAction as (...a: unknown[]) => unknown)(...args),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = "2026-10-31T10:05:00.000Z";

const order = (
  id: string,
  orderNumber: number,
  over: Partial<BoardOrderView> = {},
): BoardOrderView => ({
  id,
  orderNumber,
  tokenNumber: null,
  status: "pending_confirmation",
  kind: "table",
  tableId: `t-${id}`,
  tableLabel: `Table ${orderNumber}`,
  participantName: "Asha",
  placedAt: "2026-10-31T10:00:00.000Z",
  statusChangedAt: "2026-10-31T10:00:00.000Z",
  confirmationRequired: true,
  confirmationTimeoutMinutes: 5,
  rejectedReason: null,
  backInKitchen: false,
  delayReason: null,
  cannotMake: [],
  lines: [
    {
      id: `l-${id}`,
      itemId: "item-1",
      variantId: "var-1",
      itemName: "Dal Makhani",
      variantName: "Regular",
      dietaryMark: "veg",
      quantity: 1,
      modifiers: [],
      note: null,
      unitTotalPaise: 30000,
      lineAmountPaise: 30000,
    },
  ],
  subtotalPaise: 30000,
  totalPaise: 30000,
  stations: [],
  isTest: false,
  ...over,
});

function setup(
  canConfirm: boolean,
  orders: BoardOrderView[] = [order("a", 1), order("b", 2)],
  extra: Partial<React.ComponentProps<typeof OrdersBoard>> = {},
) {
  render(
    <OrdersBoard
      orders={orders}
      serverNow={NOW}
      branchId="branch-1"
      canConfirm={canConfirm}
      canCreate={false}
      canServe={false}
      canCancel={false}
      canVoid={false}
      orderConfirmationRequired
      {...extra}
    />,
  );
}

describe("OrdersBoard actions (UX_1.2.2)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    confirmOrderAction.mockClear();
    markOrderServedAction.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("offers Confirm, Edit and Decline on every waiting order to someone who may confirm", () => {
    setup(true);
    expect(screen.getAllByRole("button", { name: "Confirm order" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Decline" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Confirm all/ })).toBeTruthy();
  });

  it("shows the orders but no action buttons to someone who may only view them", () => {
    setup(false);
    expect(screen.getByText(/Table 1 · Asha/)).toBeTruthy();
    expect(screen.getByText(/Table 2 · Asha/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm order" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Confirm all/ })).toBeNull();
  });

  it("ignores the C and D shortcuts for someone who may only view orders", async () => {
    setup(false);
    await act(async () => void fireEvent.keyDown(window, { key: "c" }));
    await act(async () => void fireEvent.keyDown(window, { key: "d" }));
    expect(confirmOrderAction).not.toHaveBeenCalled();
    expect(screen.queryByText(/Decline order/)).toBeNull();
  });

  it("still lets someone who may confirm use the D shortcut to start a decline", async () => {
    setup(true);
    await act(async () => void fireEvent.keyDown(window, { key: "d" }));
    expect(screen.getByText(/Decline order #1/)).toBeTruthy();
  });

  it("moves the shortcut focus to the next waiting order before confirming", async () => {
    setup(true);
    await act(async () => void fireEvent.keyDown(window, { key: "ArrowDown" }));
    await act(async () => void fireEvent.keyDown(window, { key: "c" }));
    expect(confirmOrderAction).toHaveBeenCalledTimes(1);
    const sent = (confirmOrderAction.mock.calls[0] as unknown as [unknown, FormData])[1];
    expect(sent.get("orderId")).toBe("b");
  });
});

describe("OrdersBoard overview", () => {
  afterEach(cleanup);

  it("shows the day's counts on the tabs and the waiting orders first", () => {
    setup(true, [
      order("a", 1),
      order("b", 2, { status: "in_preparation" }),
      order("c", 3, { status: "ready" }),
      order("d", 4, { status: "served" }),
      order("e", 5, { status: "cancelled", rejectedReason: "Table problem" }),
    ]);
    const tabs = screen.getByRole("tablist");
    expect(within(tabs).getByRole("tab", { name: /Waiting/ }).textContent).toContain("1");
    expect(within(tabs).getByRole("tab", { name: /Open/ }).textContent).toContain("3");
    expect(within(tabs).getByRole("tab", { name: /Served/ }).textContent).toContain("1");
    // Opens on the waiting tab because something needs a decision.
    expect(screen.getByText(/Table 1 · Asha/)).toBeTruthy();
    expect(screen.queryByText(/Table 2 · Asha/)).toBeNull();
  });

  it("shows a cancelled order's reason under Cancelled", () => {
    setup(true, [order("e", 5, { status: "cancelled", rejectedReason: "Table problem" })]);
    fireEvent.click(screen.getByRole("tab", { name: /Cancelled/ }));
    expect(screen.getByText("Table problem")).toBeTruthy();
  });

  it("filters by search and says so when nothing matches", () => {
    setup(true, [order("a", 1), order("b", 2)]);
    fireEvent.change(screen.getByLabelText("Search orders"), { target: { value: "#2" } });
    expect(screen.queryByText(/Table 1 · Asha/)).toBeNull();
    expect(screen.getByText(/Table 2 · Asha/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search orders"), { target: { value: "zzz" } });
    expect(screen.getByText("No orders match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText(/Table 1 · Asha/)).toBeTruthy();
  });

  it("no longer dead-ends when confirmation is automatic: it still lists the day's orders", () => {
    setup(true, [order("a", 1, { status: "in_preparation", confirmationRequired: false })], {
      orderConfirmationRequired: false,
    });
    expect(screen.getByText("Orders are confirmed automatically.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open kitchen board/ })).toBeTruthy();
    expect(screen.getByText(/Table 1 · Asha/)).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Waiting/ })).toBeNull();
  });
});

describe("OrdersBoard serving and cancelling", () => {
  beforeEach(() => {
    markOrderServedAction.mockClear();
  });
  afterEach(cleanup);

  const ready = order("r", 7, {
    status: "ready",
    stations: [{ name: "Kitchen", status: "ready" }],
  });

  it("offers Mark served only to someone who may update tickets", () => {
    setup(true, [ready], { canServe: false });
    expect(screen.queryByRole("button", { name: "Mark served" })).toBeNull();
    cleanup();
    setup(true, [ready], { canServe: true });
    expect(screen.getByRole("button", { name: "Mark served" })).toBeTruthy();
  });

  it("asks for void rights, not cancel rights, once the kitchen has started", () => {
    setup(true, [ready], { canCancel: true, canVoid: false });
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    cleanup();
    setup(true, [ready], { canCancel: false, canVoid: true });
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();
  });

  it("offers plain cancel rights while the kitchen has not started", () => {
    const queued = order("q", 8, {
      status: "confirmed",
      stations: [{ name: "Kitchen", status: "queued" }],
    });
    setup(true, [queued], { canCancel: true, canVoid: false });
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeTruthy();
  });

  it("warns that cancelling a started order is waste", () => {
    setup(true, [ready], { canVoid: true });
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(screen.getByText(/Cancelling marks it as wasted/)).toBeTruthy();
  });
});
