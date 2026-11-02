import { describe, expect, it } from "vitest";
import { waitingOrdersMessage } from "./waiting-orders-message";

describe("waitingOrdersMessage (issue #77)", () => {
  it("reads correctly for one order", () => {
    expect(waitingOrdersMessage(1)).toBe(
      "1 order is still waiting for confirmation. Confirm or decline it before closing this table.",
    );
  });

  it("reads correctly for two or more orders", () => {
    expect(waitingOrdersMessage(2)).toBe(
      "2 orders are still waiting for confirmation. Confirm or decline them before closing this table.",
    );
    expect(waitingOrdersMessage(5)).toContain("5 orders are");
  });
});
