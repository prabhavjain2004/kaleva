import { describe, expect, it } from "vitest";
import {
  addPaise,
  allocate,
  divRoundHalfUp,
  extractInclusiveTax,
  formatInr,
  mulBps,
  parseRupees,
  roundOffToRupee,
  splitEvenly,
} from "./index";

describe("money", () => {
  it("rejects fractional paise", () => {
    expect(() => addPaise(1.5, 2)).toThrow(RangeError);
  });

  it("rounds half up, away from zero", () => {
    expect(divRoundHalfUp(5, 10)).toBe(1);
    expect(divRoundHalfUp(4, 10)).toBe(0);
    expect(divRoundHalfUp(-5, 10)).toBe(-1);
    expect(divRoundHalfUp(-4, 10)).toBe(0);
  });

  it("applies basis points", () => {
    expect(mulBps(10_000, 500)).toBe(500);
    expect(mulBps(999, 500)).toBe(50);
    expect(mulBps(990, 500)).toBe(50);
    expect(mulBps(0, 1800)).toBe(0);
  });

  it("extracts inclusive tax", () => {
    const { tax, net } = extractInclusiveTax(10_500, 500);
    expect(tax).toBe(500);
    expect(net).toBe(10_000);
    const r = extractInclusiveTax(10_000, 1800);
    expect(r.tax + r.net).toBe(10_000);
  });

  it("allocates exactly with largest remainder", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(10, [3, 3, 4])).toEqual([3, 3, 4]);
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocate(7, [0, 0])).toEqual([7, 0]);
    expect(splitEvenly(1000, 3).reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it("computes round-off to the nearest rupee", () => {
    expect(roundOffToRupee(10_049)).toBe(-49);
    expect(roundOffToRupee(10_050)).toBe(50);
    expect(roundOffToRupee(10_000)).toBe(0);
  });

  it("formats rupees with Indian grouping", () => {
    expect(formatInr(12_345_650)).toBe("₹1,23,456.50");
    expect(formatInr(-500)).toBe("-₹5.00");
    expect(formatInr(12_000, { trimZeroDecimals: true })).toBe("₹120");
  });

  it("parses typed amounts", () => {
    expect(parseRupees("120")).toBe(12_000);
    expect(parseRupees("1,200.5")).toBe(120_050);
    expect(parseRupees("₹ 99.99")).toBe(9_999);
    expect(parseRupees("1.234")).toBeNull();
    expect(parseRupees("abc")).toBeNull();
    expect(parseRupees("-5")).toBeNull();
  });

  it("property: allocation always sums to the total", () => {
    for (let i = 0; i < 500; i++) {
      const total = Math.floor(Math.random() * 1_000_000) - 200_000;
      const weights = Array.from({ length: 1 + Math.floor(Math.random() * 8) }, () =>
        Math.floor(Math.random() * 5000),
      );
      const parts = allocate(total, weights);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(parts).toHaveLength(weights.length);
    }
  });
});
