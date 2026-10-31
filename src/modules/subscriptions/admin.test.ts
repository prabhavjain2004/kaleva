import { describe, expect, it } from "vitest";
import { promoSchema } from "./admin";

const base = {
  code: "launch20",
  discountType: "percent",
  percent: 20,
  productSlugs: [],
  firstPaymentOnly: true,
  perOrgLimit: 1,
  active: true,
  reason: "Launch offer for early restaurants",
};

describe("promo code input", () => {
  it("accepts a percentage code with only the fields that matter, and normalises the code", () => {
    const parsed = promoSchema.safeParse(base);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.code).toBe("LAUNCH20");
    expect(parsed.data.validFrom).toBeNull();
    expect(parsed.data.maxRedemptions).toBeNull();
  });

  it("needs the value that matches its type", () => {
    expect(promoSchema.safeParse({ ...base, percent: undefined }).success).toBe(false);
    expect(promoSchema.safeParse({ ...base, discountType: "amount", percent: undefined }).success).toBe(false);
    expect(promoSchema.safeParse({ ...base, discountType: "amount", percent: undefined, amountPaise: 10000 }).success).toBe(true);
  });

  it("refuses a percentage above 100, a bad date order and a short reason", () => {
    expect(promoSchema.safeParse({ ...base, percent: 150 }).success).toBe(false);
    expect(promoSchema.safeParse({ ...base, validFrom: "2026-12-10", validUntil: "2026-12-01" }).success).toBe(false);
    expect(promoSchema.safeParse({ ...base, reason: "short" }).success).toBe(false);
  });
});
