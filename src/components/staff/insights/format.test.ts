import { describe, expect, it } from "vitest";
import { compactInr, hourLabel, methodLabel, percentLabel, shortDate } from "./format";

describe("insights formatting", () => {
  it("shortens rupee amounts the Indian way", () => {
    expect(compactInr(0)).toBe("₹0");
    expect(compactInr(49_900)).toBe("₹499");
    expect(compactInr(120_000)).toBe("₹1.2k");
    expect(compactInr(1_000_000)).toBe("₹10k");
    expect(compactInr(12_500_000)).toBe("₹1.3L");
    expect(compactInr(250_000_000)).toBe("₹25L");
    expect(compactInr(2_500_000_000)).toBe("₹2.5Cr");
    expect(compactInr(-120_000)).toBe("-₹1.2k");
  });
  it("labels dates, hours, methods and changes", () => {
    expect(shortDate("2026-10-31")).toBe("31 Oct");
    expect(shortDate("nonsense")).toBe("nonsense");
    expect([0, 6, 12, 13, 23].map(hourLabel)).toEqual(["12 am", "6 am", "12 pm", "1 pm", "11 pm"]);
    expect(methodLabel("upi")).toBe("UPI");
    expect(methodLabel("bank_transfer")).toBe("Bank transfer");
    expect(percentLabel(12)).toBe("+12%");
    expect(percentLabel(-5)).toBe("-5%");
    expect(percentLabel(0)).toBe("0%");
  });
});
