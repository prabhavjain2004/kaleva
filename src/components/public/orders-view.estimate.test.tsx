// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderView } from "@/modules/orders/client";
import { OrderSlip } from "./orders-view";

vi.mock("@/components/public/locale-context", async () => {
  const { translate } = await import("@/lib/i18n");
  return { useT: () => (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars) };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CONFIRMED = new Date("2026-11-02T12:00:00.000Z");
const at = (minutes: number) => CONFIRMED.getTime() + minutes * 60_000;

function order(over: Partial<OrderView>): OrderView {
  return {
    id: "o1",
    orderNumber: 4,
    tokenNumber: null,
    status: "in_preparation",
    rejectedReason: null,
    placedAt: "2026-11-02T11:58:00.000Z",
    confirmationRequired: true,
    subtotalPaise: 40000,
    serviceChargePaise: 0,
    taxPaise: 0,
    roundOffPaise: 0,
    totalPaise: 40000,
    pricesIncludeTax: true,
    isTest: false,
    estimateMinutes: 20,
    confirmedAt: CONFIRMED.toISOString(),
    delayed: false,
    lines: [
      { itemName: "Paneer Tikka", variantName: "Regular", dietaryMark: "veg", quantity: 1, modifiers: [], note: null, lineAmountPaise: 40000 },
    ],
    placedBy: { name: "You", mine: true },
    ...over,
  };
}

describe("OrderSlip ready hint (issue #78)", () => {
  afterEach(() => cleanup());

  it("says about how long is left, counted from when it was confirmed", () => {
    render(<OrderSlip order={order({})} timezone="Asia/Kolkata" nowMs={at(5)} />);
    expect(screen.getByText("Usually ready in about 15 min")).toBeTruthy();
  });

  it("says Almost ready once past the estimate, never a negative countdown", () => {
    render(<OrderSlip order={order({})} timezone="Asia/Kolkata" nowMs={at(30)} />);
    expect(screen.getByText("Almost ready")).toBeTruthy();
    expect(screen.queryByText(/Usually ready/)).toBeNull();
  });

  it("says nothing for an order with no estimate, one not yet confirmed, or one that is ready", () => {
    for (const over of [
      { estimateMinutes: null },
      { status: "pending_confirmation" as const, confirmedAt: null },
      { status: "ready" as const },
    ]) {
      render(<OrderSlip order={order(over)} timezone="Asia/Kolkata" nowMs={at(5)} />);
      expect(screen.queryByText(/Usually ready|Almost ready/)).toBeNull();
      cleanup();
    }
  });
});
