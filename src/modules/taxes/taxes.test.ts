import { describe, expect, it } from "vitest";
import { gstinCheckChar, validateGstin } from "./gstin";
import { effectiveRate, type RateRow } from "./rates";

describe("GSTIN (Tech_2.6.2)", () => {
  // Public sample numbers with correct check characters.
  const samples = ["27AAPFU0939F1ZV", "29ABCDE1234F1Z5", "07AAACG2115R1ZN"];
  it("accepts a well-formed number with the right check character", () => {
    const good = (g: string) => g.slice(0, 14) + gstinCheckChar(g.slice(0, 14));
    for (const s of samples) {
      const fixed = good(s);
      expect(validateGstin(fixed).ok, fixed).toBe(true);
    }
    expect(validateGstin("27AAPFU0939F1ZV")).toMatchObject({ ok: true, stateCode: "27", pan: "AAPFU0939F" });
  });
  it("is forgiving about case and spaces", () => {
    expect(validateGstin(" 27aapfu0939f1zv ").ok).toBe(true);
  });
  it("says what is wrong", () => {
    expect(validateGstin("27AAPFU0939F1Z")).toEqual({ ok: false, message: "GSTIN should be 15 characters." });
    expect(validateGstin("27AAPFU0939F1ZX")).toMatchObject({ ok: false, message: expect.stringMatching(/does not match/) });
    expect(validateGstin("99ZZZZZ0000Z1Z0")).toMatchObject({ ok: false });
    expect(validateGstin("00AAPFU0939F1ZV")).toMatchObject({ ok: false, message: expect.stringMatching(/state code/) });
    expect(validateGstin("ABAAPFU0939F1ZV").ok).toBe(false);
  });
});

describe("tax rates with effective dates (Tech_2.6.1)", () => {
  const rows: RateRow[] = [
    { name: "GST 5%", rateBp: 500, validFrom: "2024-01-01" },
    { name: "GST 5%", rateBp: 600, validFrom: "2026-04-01" },
    { name: "GST 18%", rateBp: 1800, validFrom: "2024-01-01" },
  ];
  it("uses the rate in force on a date, so a change never alters the past", () => {
    expect(effectiveRate(rows, "GST 5%", "2025-12-31")?.rateBp).toBe(500);
    expect(effectiveRate(rows, "GST 5%", "2026-04-01")?.rateBp).toBe(600);
    expect(effectiveRate(rows, "GST 18%", "2030-01-01")?.rateBp).toBe(1800);
  });
  it("returns nothing before the first rate or for an unknown name", () => {
    expect(effectiveRate(rows, "GST 5%", "2023-12-31")).toBeNull();
    expect(effectiveRate(rows, "Nope", "2026-01-01")).toBeNull();
  });
});
