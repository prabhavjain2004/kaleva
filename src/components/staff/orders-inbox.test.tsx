// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingOrderView } from "@/modules/orders/client";
import { OrdersInbox } from "./orders-inbox";

const refresh = vi.fn();
const confirmOrderAction = vi.fn(async () => ({ status: "ok" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/app/(staff)/app/(shell)/orders/actions", () => ({
  confirmAllOrdersAction: vi.fn(),
  confirmOrderAction: (...args: unknown[]) =>
    (confirmOrderAction as (...a: unknown[]) => unknown)(...args),
  declineOrderAction: vi.fn(),
  editAndConfirmOrderAction: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const order = (id: string, orderNumber: number): PendingOrderView => ({
  id,
  orderNumber,
  tableId: `t-${id}`,
  tableLabel: `Table ${orderNumber}`,
  participantName: "Asha",
  placedAt: "2026-10-27T10:00:00.000Z",
  ageMinutes: 0,
  isLate: false,
  confirmationTimeoutMinutes: 5,
  items: [
    {
      id: `l-${id}`,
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
  isTest: false,
});

function setup(canConfirm: boolean) {
  render(
    <OrdersInbox
      initialOrders={[order("a", 1), order("b", 2)]}
      branchId="branch-1"
      canConfirm={canConfirm}
      canCreate={false}
      orderConfirmationRequired
    />,
  );
}

describe("OrdersInbox actions (UX_1.2.2)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    confirmOrderAction.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("offers Confirm, Edit and Decline on every order to someone who may confirm", () => {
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
});
