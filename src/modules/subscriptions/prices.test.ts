import { describe, expect, it } from "vitest";
import { activePlanPrices, readPlanPrices, withPlanPrice } from "./prices";

describe("product price list", () => {
  it("reads valid entries sorted by length", () => {
    const list = readPlanPrices([
      { durationDays: 90, pricePaise: 120000, active: true },
      { durationDays: 30, pricePaise: 49900, active: true },
    ]);
    expect(list.map((p) => p.durationDays)).toEqual([30, 90]);
  });

  it("fails closed: leaves out invalid entries and repeated lengths", () => {
    const list = readPlanPrices([
      { durationDays: 30, pricePaise: 49900, active: true },
      { durationDays: 30, pricePaise: 1, active: true },
      { durationDays: 0, pricePaise: 100, active: true },
      { durationDays: 60, pricePaise: -5, active: true },
      { durationDays: 60, pricePaise: 100.5, active: true },
      { durationDays: 60, pricePaise: "100", active: true },
      { durationDays: 60, pricePaise: 100 },
      null,
      "x",
    ]);
    expect(list).toEqual([{ durationDays: 30, pricePaise: 49900, active: true }]);
  });

  it("treats anything that is not a list as no prices", () => {
    expect(readPlanPrices(null)).toEqual([]);
    expect(readPlanPrices({})).toEqual([]);
    expect(readPlanPrices("[]")).toEqual([]);
  });

  it("keeps only active prices for sale", () => {
    const list = activePlanPrices([
      { durationDays: 30, pricePaise: 49900, active: true },
      { durationDays: 90, pricePaise: 120000, active: false },
    ]);
    expect(list.map((p) => p.durationDays)).toEqual([30]);
  });

  it("sets a price for a new length and replaces an existing one", () => {
    const start = [{ durationDays: 30, pricePaise: 49900, active: true }];
    const added = withPlanPrice(start, { durationDays: 90, pricePaise: 120000, active: true });
    expect(added.map((p) => p.durationDays)).toEqual([30, 90]);
    const replaced = withPlanPrice(added, { durationDays: 30, pricePaise: 59900, active: false });
    expect(replaced).toEqual([
      { durationDays: 30, pricePaise: 59900, active: false },
      { durationDays: 90, pricePaise: 120000, active: true },
    ]);
  });

  it("refuses an invalid price and a list that would be too long", () => {
    expect(() => withPlanPrice([], { durationDays: 30, pricePaise: -1, active: true })).toThrow();
    const full = Array.from({ length: 50 }, (_, i) => ({ durationDays: i + 1, pricePaise: 100, active: true }));
    expect(() => withPlanPrice(full, { durationDays: 51, pricePaise: 100, active: true })).toThrow();
    expect(withPlanPrice(full, { durationDays: 50, pricePaise: 200, active: true })).toHaveLength(50);
  });
});
