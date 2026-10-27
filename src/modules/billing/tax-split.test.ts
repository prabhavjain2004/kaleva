import { describe, expect, it } from "vitest";
import { taxDisplayLines } from "./tax-split";

const item = (rateName: string, rateBp: number, taxPaise: number) => ({
  rateName,
  rateBp,
  taxablePaise: 0,
  taxPaise,
});

describe("taxDisplayLines (issue #34)", () => {
  it("shows GST as half CGST and half SGST", () => {
    expect(taxDisplayLines([item("GST", 500, 1000)])).toEqual([
      { label: "CGST 2.5%", taxPaise: 500 },
      { label: "SGST 2.5%", taxPaise: 500 },
    ]);
    expect(taxDisplayLines([item("GST", 1800, 1800)])).toEqual([
      { label: "CGST 9%", taxPaise: 900 },
      { label: "SGST 9%", taxPaise: 900 },
    ]);
  });

  it("gives an odd paisa to CGST so the two always add up to the tax", () => {
    const [cgst, sgst] = taxDisplayLines([item("GST", 500, 1001)]);
    expect(cgst).toEqual({ label: "CGST 2.5%", taxPaise: 501 });
    expect(sgst).toEqual({ label: "SGST 2.5%", taxPaise: 500 });
    expect((cgst?.taxPaise ?? 0) + (sgst?.taxPaise ?? 0)).toBe(1001);
  });

  it("lists several rates from the lowest, and skips a rate with no tax", () => {
    const lines = taxDisplayLines([
      item("GST", 1800, 360),
      item("GST", 500, 100),
      item("GST", 0, 0),
    ]);
    expect(lines.map((l) => l.label)).toEqual(["CGST 2.5%", "SGST 2.5%", "CGST 9%", "SGST 9%"]);
    expect(lines.reduce((sum, l) => sum + l.taxPaise, 0)).toBe(460);
  });

  it("shows a tax that is not GST under its own name", () => {
    expect(taxDisplayLines([item("VAT", 1400, 700)])).toEqual([
      { label: "VAT 14%", taxPaise: 700 },
    ]);
  });

  it("returns nothing for a bill with no tax", () => {
    expect(taxDisplayLines([])).toEqual([]);
  });
});
