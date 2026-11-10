import { describe, expect, it } from "vitest";
import { reachedZero, soldOutTargets } from "./sold-out";

describe("reachedZero", () => {
  it("is true only when stock goes from above zero to zero or below", () => {
    expect(reachedZero(300, 0)).toBe(true);
    expect(reachedZero(300, -50)).toBe(true);
    expect(reachedZero(300, 100)).toBe(false);
    // Already at or below zero: a manager's later "available again" is not undone by every order.
    expect(reachedZero(0, -100)).toBe(false);
    expect(reachedZero(-100, -200)).toBe(false);
  });
});

describe("soldOutTargets", () => {
  it("maps recipe rows to a dish, a size or an extra and drops repeats", () => {
    const targets = soldOutTargets([
      { menuItemId: "i1", variantId: null, modifierId: null },
      { menuItemId: "i1", variantId: null, modifierId: null },
      { menuItemId: "i2", variantId: "v1", modifierId: null },
      { menuItemId: "i3", variantId: null, modifierId: "m1" },
    ]);
    expect(targets).toEqual([
      { kind: "item", id: "i1", itemId: "i1" },
      { kind: "variant", id: "v1", itemId: "i2" },
      { kind: "modifier", id: "m1" },
    ]);
  });
});
