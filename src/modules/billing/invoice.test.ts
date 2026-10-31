import { describe, expect, it } from "vitest";
import { INVOICE_NUMBER_MAX_LENGTH, formatInvoiceNumber, getFinancialYear } from "./invoice";

describe("invoice number format (issue #62)", () => {
  it("is outlet code, short financial year and five digits", () => {
    expect(formatInvoiceNumber("B1", "2026-27", 1)).toBe("B1/26-27/00001");
    expect(formatInvoiceNumber("B12", "2027-28", 345)).toBe("B12/27-28/00345");
    expect(formatInvoiceNumber("B1", getFinancialYear("2027-03-31"), 7)).toBe("B1/26-27/00007");
  });

  it("stays within the 16 characters rule 46 allows, using only letters, numbers, slash and hyphen", () => {
    for (const code of ["B1", "B9", "B10", "B99", "B999"]) {
      const n = formatInvoiceNumber(code, "2026-27", 99999);
      expect(n.length).toBeLessThanOrEqual(INVOICE_NUMBER_MAX_LENGTH);
      expect(n).toMatch(/^[A-Za-z0-9/-]+$/);
    }
  });

  it("is different for two outlets in the same year and sequence", () => {
    expect(formatInvoiceNumber("B1", "2026-27", 1)).not.toBe(formatInvoiceNumber("B2", "2026-27", 1));
  });
});
