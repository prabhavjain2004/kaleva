import { describe, expect, it } from "vitest";
import { receiptDocument, ticketDocument } from "./documents";
import { charsPerLine, encodeEscPos, renderPlainText, toPrintable, twoColumns, wrapText } from "./escpos";

describe("ESC/POS output (Tech_9.5.1)", () => {
  it("sizes lines for the paper", () => {
    expect(charsPerLine(58)).toBe(32);
    expect(charsPerLine(80)).toBe(48);
  });
  it("replaces characters a thermal printer cannot show", () => {
    expect(toPrintable("₹250 – café")).toBe("Rs 250 - cafe");
    expect(toPrintable("चाय")).toBe("???");
    expect(toPrintable("\u0000a")).toBe("?a");
  });
  it("wraps at spaces and cuts a word that is too long", () => {
    expect(wrapText("one two three four", 9)).toEqual(["one two", "three", "four"]);
    expect(wrapText("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
    expect(wrapText("a\n\nb", 10)).toEqual(["a", "", "b"]);
  });
  it("lines up a left and a right part", () => {
    const line = twoColumns("Paneer Tikka", "Rs 250.00", 32);
    expect(line).toHaveLength(32);
    expect(line.startsWith("Paneer Tikka")).toBe(true);
    expect(line.endsWith("Rs 250.00")).toBe(true);
  });
  it("starts with initialise and ends with a cut", () => {
    const bytes = encodeEscPos(
      { title: "t", lines: [{ text: "Hello", align: "center", bold: true }] },
      80,
    );
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...bytes.subarray(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(bytes.toString("latin1")).toContain("Hello");
  });
  it("never emits a byte outside 7-bit ASCII for text", () => {
    const bytes = encodeEscPos({ title: "t", lines: [{ text: "₹ चाय é" }] }, 58);
    expect(/[\u0080-ÿ]/.test(bytes.toString("latin1"))).toBe(false);
  });
  it("lays out a ticket and a receipt", () => {
    const ticket = ticketDocument({
      orderNumber: 7,
      tableLabel: "Table 4",
      stationName: "Kitchen",
      at: "8:15 pm",
      items: [
        { quantity: 2, name: "Paneer Tikka", variant: "Half", modifiers: ["Extra mint"], note: "No onion" },
      ],
    });
    const text = renderPlainText(ticket, 80);
    expect(text).toContain("#007");
    expect(text).toContain("2 x Paneer Tikka (Half)");
    expect(text).toContain("+ Extra mint");
    expect(text).toContain("Note: No onion");

    const receipt = receiptDocument(
      {
        restaurantName: "Spice Route",
        branchName: "Main",
        branchAddress: null,
        gstin: "27AAPFU0939F1ZV",
        invoiceNumber: "INV/B1/2026-27/00001",
        invoiceDate: "2026-10-22",
        tableLabel: "Table 4",
        billDate: "2026-10-22",
        lines: [{ quantity: 2, name: "Paneer Tikka", netPaise: 50000 }],
        subtotalPaise: 50000,
        discountPaise: 0,
        serviceChargePaise: 0,
        taxTotalPaise: 2500,
        roundOffPaise: 0,
        totalPaise: 52500,
        payments: [{ method: "upi_manual", amountPaise: 52500 }],
      },
      58,
    );
    const out = renderPlainText(receipt, 58);
    expect(out).toContain("GSTIN 27AAPFU0939F1ZV");
    expect(out).toContain("TOTAL");
    expect(out).toContain("UPI");
    expect(out.split("\n").every((l) => l.length <= 32)).toBe(true);
  });

  it("prints the legal name, the address and the tax as CGST and SGST (issue #34)", () => {
    const receipt = receiptDocument(
      {
        restaurantName: "Spice Route",
        legalName: "Spice Route Hospitality Pvt Ltd",
        branchName: "Main",
        branchAddress: "12 MG Road, Pune, Maharashtra 411001",
        gstin: "27AAPFU0939F1ZV",
        invoiceNumber: "INV/B1/2026-27/00001",
        invoiceDate: "2026-10-22",
        tableLabel: "Table 4",
        billDate: "2026-10-22",
        lines: [{ quantity: 2, name: "Paneer Tikka", netPaise: 50000 }],
        subtotalPaise: 50000,
        discountPaise: 0,
        serviceChargePaise: 0,
        taxTotalPaise: 2500,
        taxLines: [
          { label: "CGST 2.5%", taxPaise: 1250 },
          { label: "SGST 2.5%", taxPaise: 1250 },
        ],
        roundOffPaise: 0,
        totalPaise: 52500,
        payments: [{ method: "cash", amountPaise: 52500 }],
      },
      80,
    );
    const out = renderPlainText(receipt, 80);
    expect(out).toContain("Spice Route Hospitality Pvt Ltd");
    expect(out).toContain("12 MG Road, Pune, Maharashtra 411001");
    expect(out).toContain("GSTIN 27AAPFU0939F1ZV");
    expect(out).toContain("CGST 2.5%");
    expect(out).toContain("SGST 2.5%");
    expect(out).not.toMatch(/^Tax\b/m);
  });

  it("falls back to one Tax line when no tax lines are given", () => {
    const receipt = receiptDocument(
      {
        restaurantName: "Spice Route",
        branchName: "Main",
        branchAddress: null,
        gstin: null,
        invoiceNumber: null,
        invoiceDate: null,
        tableLabel: "Table 4",
        billDate: "2026-10-22",
        lines: [{ quantity: 1, name: "Tea", netPaise: 10000 }],
        subtotalPaise: 10000,
        discountPaise: 0,
        serviceChargePaise: 0,
        taxTotalPaise: 500,
        roundOffPaise: 0,
        totalPaise: 10500,
        payments: [],
      },
      80,
    );
    expect(renderPlainText(receipt, 80)).toMatch(/^Tax\b/m);
  });
});
