import { describe, expect, it } from "vitest";
import { escapeCsvCell, rupees, toCsv } from "./csv";

describe("CSV writing", () => {
  it("quotes cells that need it", () => {
    expect(escapeCsvCell('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvCell(null)).toBe("");
  });
  it("stops a spreadsheet running text as a formula", () => {
    for (const bad of ['=HYPERLINK("http://x")', "+cmd", "-cmd", "@SUM(A1)", "\tTab", "\rCR"]) {
      expect(escapeCsvCell(bad).replace(/^"/, "").startsWith("'"), bad).toBe(true);
    }
  });
  it("leaves numbers, including negatives, alone", () => {
    expect(escapeCsvCell(-12.5)).toBe("-12.5");
    expect(escapeCsvCell("-12.50")).toBe("-12.50");
    expect(escapeCsvCell(42)).toBe("42");
  });
  it("writes rows and rupees", () => {
    expect(toCsv(["A", "B"], [[1, "x"]])).toBe("A,B\n1,x");
    expect(rupees(12345)).toBe("123.45");
    expect(rupees(null)).toBe("0.00");
  });
});
