import { describe, expect, it } from "vitest";
import type { BoardOrderView } from "@/modules/orders/client";
import {
  ageText,
  countByTab,
  inTab,
  kitchenStarted,
  matchesQuery,
  orderValuePaise,
  progressIndex,
  stageOf,
} from "./orders-board-logic";

const order = (over: Partial<BoardOrderView> = {}): BoardOrderView => ({
  id: "o1",
  orderNumber: 42,
  tokenNumber: null,
  status: "confirmed",
  kind: "table",
  tableId: "t1",
  tableLabel: "Table 7",
  participantName: "Asha",
  placedAt: "2026-10-31T10:00:00.000Z",
  statusChangedAt: "2026-10-31T10:00:00.000Z",
  confirmationRequired: false,
  confirmationTimeoutMinutes: 5,
  rejectedReason: null,
  backInKitchen: false,
  delayReason: null,
  cannotMake: [],
  lines: [
    {
      id: "l1",
      itemId: "i1",
      variantId: "v1",
      itemName: "Paneer Tikka",
      variantName: "Regular",
      dietaryMark: "veg",
      quantity: 2,
      modifiers: [],
      note: null,
      unitTotalPaise: 25000,
      lineAmountPaise: 50000,
    },
  ],
  subtotalPaise: 50000,
  totalPaise: 52500,
  stations: [],
  isTest: false,
  ...over,
});

describe("order stages", () => {
  it("puts every status in exactly one stage", () => {
    expect(stageOf("pending_confirmation")).toBe("waiting");
    expect(stageOf("confirmed")).toBe("kitchen");
    expect(stageOf("in_preparation")).toBe("kitchen");
    expect(stageOf("ready")).toBe("ready");
    expect(stageOf("served")).toBe("done");
    expect(stageOf("settled")).toBe("done");
    expect(stageOf("rejected")).toBe("closed");
    expect(stageOf("cancelled")).toBe("closed");
  });

  it("counts open orders across waiting, kitchen and ready, and nothing finished", () => {
    const counts = countByTab([
      order({ status: "pending_confirmation" }),
      order({ status: "in_preparation" }),
      order({ status: "ready" }),
      order({ status: "served" }),
      order({ status: "rejected" }),
    ]);
    expect(counts).toEqual({ active: 3, waiting: 1, kitchen: 1, ready: 1, done: 1, closed: 1 });
    expect(inTab(order({ status: "served" }), "active")).toBe(false);
    expect(inTab(order({ status: "ready" }), "active")).toBe(true);
  });

  it("leaves cancelled and declined orders out of the value ordered", () => {
    expect(
      orderValuePaise([
        order({ status: "served", totalPaise: 10000 }),
        order({ status: "pending_confirmation", totalPaise: 5000 }),
        order({ status: "cancelled", totalPaise: 99900 }),
        order({ status: "rejected", totalPaise: 99900 }),
      ]),
    ).toBe(15000);
  });

  it("gives no progress to a declined or cancelled order", () => {
    expect(progressIndex("pending_confirmation")).toBe(0);
    expect(progressIndex("settled")).toBe(4);
    expect(progressIndex("cancelled")).toBeNull();
    expect(progressIndex("rejected")).toBeNull();
  });

  it("treats cooking or ready as the kitchen having started", () => {
    expect(kitchenStarted({ stations: [{ name: "Kitchen", status: "queued" }] })).toBe(false);
    expect(kitchenStarted({ stations: [{ name: "Kitchen", status: "accepted" }] })).toBe(false);
    expect(
      kitchenStarted({
        stations: [
          { name: "Bar", status: "queued" },
          { name: "Kitchen", status: "preparing" },
        ],
      }),
    ).toBe(true);
    expect(kitchenStarted({ stations: [{ name: "Kitchen", status: "ready" }] })).toBe(true);
  });
});

describe("searching orders", () => {
  it("finds an order by number however it is typed", () => {
    for (const q of ["42", "#42", "042", " 42 "]) expect(matchesQuery(order(), q)).toBe(true);
    expect(matchesQuery(order(), "41")).toBe(false);
  });

  it("finds a counter order by its token", () => {
    expect(matchesQuery(order({ orderNumber: 9, tokenNumber: 17 }), "17")).toBe(true);
  });

  it("finds an order by table, guest or dish, ignoring case", () => {
    expect(matchesQuery(order(), "table 7")).toBe(true);
    expect(matchesQuery(order(), "ASHA")).toBe(true);
    expect(matchesQuery(order(), "tikka")).toBe(true);
    expect(matchesQuery(order(), "biryani")).toBe(false);
  });

  it("shows everything for an empty search", () => {
    expect(matchesQuery(order(), "   ")).toBe(true);
  });
});

describe("age text", () => {
  it("reads naturally from seconds to hours", () => {
    expect(ageText(0)).toBe("Just now");
    expect(ageText(12)).toBe("12 min ago");
    expect(ageText(60)).toBe("1 h ago");
    expect(ageText(65)).toBe("1 h 5 min ago");
  });
});
