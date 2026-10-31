import { describe, expect, it } from "vitest";
import { assertBusinessDate, assertReportRange, billNetSalesPaise, isBusinessDateString } from "./figures";

describe("billNetSalesPaise", () => {
  it("is the price without tax when prices exclude tax", () => {
    // 200.00 of food, 10.00 service charge, 10.00 GST on the food, no round-off.
    expect(
      billNetSalesPaise({ totalPaise: 22000, roundOffPaise: 0, serviceChargePaise: 1000, taxTotalPaise: 1000 }),
    ).toBe(20000);
  });

  it("takes the tax inside the price out when prices include tax", () => {
    // Menu price 210.00 with 5% inside (10.00), service charge 21.00 that is not taxable, 0 round-off.
    expect(
      billNetSalesPaise({ totalPaise: 23100, roundOffPaise: 0, serviceChargePaise: 2100, taxTotalPaise: 1000 }),
    ).toBe(20000);
  });

  it("gives the same net when the service charge is taxable and tax is added on top of it", () => {
    // 21000 + 2100 + 105 = 23205, round-off -5 => 23200. Tax is 1000 inside plus 105 on the charge.
    expect(
      billNetSalesPaise({ totalPaise: 23200, roundOffPaise: -5, serviceChargePaise: 2100, taxTotalPaise: 1105 }),
    ).toBe(20000);
  });

  it("never goes below zero", () => {
    expect(billNetSalesPaise({ totalPaise: 0, roundOffPaise: 0, serviceChargePaise: 0, taxTotalPaise: 50 })).toBe(0);
  });
});

describe("business date checks", () => {
  it("accepts real dates only", () => {
    expect(isBusinessDateString("2026-04-17")).toBe(true);
    expect(isBusinessDateString("2028-02-29")).toBe(true);
    for (const bad of ["", "2026-4-17", "2026-02-30", "2027-02-29", "2026-13-01", "17-04-2026", "2026-04-17T00:00:00Z"]) {
      expect(isBusinessDateString(bad)).toBe(false);
    }
    expect(() => assertBusinessDate("2026-02-30")).toThrow();
  });

  it("checks a range", () => {
    expect(() => assertReportRange({})).not.toThrow();
    expect(() => assertReportRange({ from: "2026-04-01", to: "2026-04-01" })).not.toThrow();
    expect(() => assertReportRange({ from: "2026-04-02", to: "2026-04-01" })).toThrow();
    expect(() => assertReportRange({ from: "nope" })).toThrow();
  });
});
