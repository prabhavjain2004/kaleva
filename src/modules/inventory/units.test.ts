import { describe, expect, it } from "vitest";
import {
  convertQuantity,
  formatQuantity,
  milliToDecimal,
  parseMilli,
  toMilli,
  weightedAverageCost,
} from "./units";

describe("units and conversions (Tech_9.1.1)", () => {
  it("converts inside a family exactly and refuses across families", () => {
    expect(convertQuantity(1.5, "kg", "g")).toBe(1500);
    expect(convertQuantity(250, "ml", "l")).toBe(0.25);
    expect(convertQuantity(3, "pcs", "pcs")).toBe(3);
    expect(convertQuantity(1, "kg", "l")).toBeNull();
    expect(convertQuantity(1, "pcs", "g")).toBeNull();
  });
  it("keeps quantities as whole thousandths so sums do not drift", () => {
    expect(toMilli(0.1) + toMilli(0.2)).toBe(toMilli(0.3));
    expect(milliToDecimal(1500)).toBe("1.500");
    expect(parseMilli("2.250")).toBe(2250);
    expect(parseMilli(null)).toBe(0);
    expect(formatQuantity(1500)).toBe("1.5");
    expect(formatQuantity(2000)).toBe("2");
  });
  it("averages cost by weight (Tech_9.1.3)", () => {
    // 10 units at 100, then 10 more at 200: the average is 150.
    expect(weightedAverageCost(10_000, 100, 10_000, 200)).toBe(150);
    // Nothing on hand, or a negative balance: the new cost stands.
    expect(weightedAverageCost(0, 100, 5_000, 300)).toBe(300);
    expect(weightedAverageCost(-2_000, 100, 5_000, 300)).toBe(300);
    // Nothing received changes nothing.
    expect(weightedAverageCost(10_000, 100, 0, 999)).toBe(100);
  });
});
