import { describe, expect, it } from "vitest";
import { pointsForBill } from "./service";

describe("loyalty points (PRD_9.4.2)", () => {
  const rule = { pointsPerBlock: 1, blockPaise: 10_000 };
  it("gives points per full block spent, rounded down", () => {
    expect(pointsForBill(0, rule)).toBe(0);
    expect(pointsForBill(9_999, rule)).toBe(0);
    expect(pointsForBill(10_000, rule)).toBe(1);
    expect(pointsForBill(52_500, rule)).toBe(5);
  });
  it("scales with the rule", () => {
    expect(pointsForBill(52_500, { pointsPerBlock: 3, blockPaise: 5_000 })).toBe(30);
  });
  it("gives nothing for a refund or a negative total", () => {
    expect(pointsForBill(-100, rule)).toBe(0);
  });
});
