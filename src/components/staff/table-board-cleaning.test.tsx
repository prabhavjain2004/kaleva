// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TableBoardItemView } from "@/modules/orders/client";
import { TableBoardView } from "./table-board-ui";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./use-live-refresh", () => ({ useLiveRefresh: vi.fn() }));
vi.mock("@/app/(staff)/app/(shell)/tables/actions", () => ({
  manualCloseTableAction: vi.fn(),
  markTableCleanedAction: vi.fn(),
  transferTableAction: vi.fn(),
  unlockTableOrderingAction: vi.fn(),
}));

function tile(over: Partial<TableBoardItemView>): TableBoardItemView {
  return {
    kind: "table",
    guestName: null,
    tableId: "t1",
    tableLabel: "Table 1",
    seats: 4,
    areaId: null,
    areaName: "Main floor",
    status: "free",
    cleaningMinutes: null,
    sessionId: null,
    openOrderCount: 0,
    oldestOrderMinutes: null,
    totalPaise: 0,
    hasCallWaiter: false,
    hasBillRequest: false,
    ...over,
  };
}

function show(t: TableBoardItemView, canClean: boolean) {
  render(
    <TableBoardView
      branchId="branch-1"
      tables={[t]}
      canTransfer={false}
      canClose={false}
      canUnlock={false}
      canCreateOrder={false}
      canClean={canClean}
    />,
  );
}

describe("floor tile for a table that needs cleaning (issue #80)", () => {
  afterEach(() => cleanup());

  it("shows the state with the minutes, and a Cleaned button for someone who may tap it", () => {
    show(tile({ status: "needs_cleaning", cleaningMinutes: 7 }), true);
    expect(screen.getByText("Needs cleaning · 7m")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cleaned" })).toBeTruthy();
  });

  it("shows the state without a button to someone who may not clean", () => {
    show(tile({ status: "needs_cleaning", cleaningMinutes: 0 }), false);
    expect(screen.getByText("Needs cleaning")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cleaned" })).toBeNull();
  });

  it("shows a free table as Free with no Cleaned button", () => {
    show(tile({}), true);
    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cleaned" })).toBeNull();
  });
});
