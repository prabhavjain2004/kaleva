import { describe, expect, it } from "vitest";
import { SERVICE_INVOICE_NUMBER_MAX_LENGTH, SERVICE_TAX_RATE_BP, formatServiceInvoiceNumber, serviceFinancialYear } from "./invoices";

describe("Kaleva's own invoice number (issue #16)", () => {
  it("is KSI, short financial year and five digits", () => {
    expect(formatServiceInvoiceNumber("2026-27", 1)).toBe("KSI/26-27/00001");
    expect(formatServiceInvoiceNumber(serviceFinancialYear("2027-03-31"), 345)).toBe("KSI/26-27/00345");
    expect(formatServiceInvoiceNumber(serviceFinancialYear("2027-04-01"), 7)).toBe("KSI/27-28/00007");
  });

  it("stays within 16 characters, using only letters, numbers, slash and hyphen", () => {
    const n = formatServiceInvoiceNumber("2026-27", 99999);
    expect(n.length).toBeLessThanOrEqual(SERVICE_INVOICE_NUMBER_MAX_LENGTH);
    expect(n).toMatch(/^[A-Za-z0-9/-]+$/);
  });

  it("charges no GST while Kaleva is not registered (A161)", () => {
    expect(SERVICE_TAX_RATE_BP).toBe(0);
  });
});
