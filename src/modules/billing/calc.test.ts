import { describe, expect, it } from "vitest";
import { calculateBill } from "./calc";

describe("Phase 6 — Money and Tax Engine (Tech_6.1, HLD_6.1)", () => {
  it("calculates basic tax-exclusive bill without discount", () => {
    // 2 x Paneer Tikka (32000 paise each) = 64000
    // 1 x Butter Naan (6000 paise) = 6000
    // Subtotal = 70000 paise (₹700.00)
    // GST 5% = 3500 paise (₹35.00)
    // Round-off = 0
    // Total = 73500 paise (₹735.00)
    const result = calculateBill({
      lines: [
        {
          id: "1",
          itemName: "Paneer Tikka",
          variantName: "Full",
          quantity: 2,
          unitPricePaise: 32000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
        {
          id: "2",
          itemName: "Butter Naan",
          variantName: "Standard",
          quantity: 1,
          unitPricePaise: 6000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
      ],
      pricingMode: "tax_exclusive",
    });

    expect(result.subtotalPaise).toBe(70000);
    expect(result.discountPaise).toBe(0);
    expect(result.discountedSubtotalPaise).toBe(70000);
    expect(result.taxTotalPaise).toBe(3500);
    expect(result.roundOffPaise).toBe(0);
    expect(result.totalPaise).toBe(73500);
    expect(result.duePaise).toBe(73500);
    expect(result.taxBreakup).toHaveLength(1);
    expect(result.taxBreakup[0]!.taxablePaise).toBe(70000);
    expect(result.taxBreakup[0]!.taxPaise).toBe(3500);
  });

  it("applies UX_6.2.1 Golden Fixture with discount, service charge and round-off", () => {
    // UX_6.2.1 example layout:
    // 2 x Paneer Tikka (Full) = Rs 640.00 (64000)
    // 1 x Butter Naan = Rs 60.00 (6000)
    // 1 x Dal Makhani = Rs 240.00 (24000)
    // Subtotal = Rs 940.00 (94000)
    // Discount (10%) = -Rs 94.00 (9400)
    // Discounted subtotal = Rs 846.00 (84600)
    // Service charge (5% on 846) = Rs 42.30 (4230) -> (or if 47 on 940)
    // Let's test with 5% service charge (taxable) & 5% GST:
    const result = calculateBill({
      lines: [
        {
          id: "1",
          itemName: "Paneer Tikka",
          variantName: "Full",
          quantity: 2,
          unitPricePaise: 32000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
        {
          id: "2",
          itemName: "Butter Naan",
          variantName: "Standard",
          quantity: 1,
          unitPricePaise: 6000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
        {
          id: "3",
          itemName: "Dal Makhani",
          variantName: "Regular",
          quantity: 1,
          unitPricePaise: 24000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
      ],
      billDiscount: { type: "percent", percentBp: 1000 }, // 10%
      serviceCharge: { enabled: true, rateBp: 500, taxable: true }, // 5%
      pricingMode: "tax_exclusive",
    });

    expect(result.subtotalPaise).toBe(94000);
    expect(result.discountPaise).toBe(9400);
    expect(result.discountedSubtotalPaise).toBe(84600);
    expect(result.serviceChargePaise).toBe(4230); // 5% of 84600

    // Taxable base = 84600 + 4230 = 88830
    // 5% tax on 88830 = 4441.5 -> 4442 paise (due to line shares)
    expect(result.taxTotalPaise).toBe(4442);

    // Total before roundoff = 84600 + 4230 + 4442 = 93272
    // Nearest rupee of 93272 is 93300 (difference +28 paise)
    expect(result.roundOffPaise).toBe(28);
    expect(result.totalPaise).toBe(93300);
    expect(result.duePaise).toBe(93300);
  });

  it("handles comped and voided lines properly", () => {
    const result = calculateBill({
      lines: [
        {
          id: "1",
          itemName: "Paneer Tikka",
          variantName: "Full",
          quantity: 1,
          unitPricePaise: 30000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
          status: "active",
        },
        {
          id: "2",
          itemName: "Lemonade",
          variantName: "Glass",
          quantity: 1,
          unitPricePaise: 5000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
          status: "comped", // 100% comp
        },
        {
          id: "3",
          itemName: "Accidental Item",
          variantName: "Plate",
          quantity: 1,
          unitPricePaise: 15000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
          status: "voided", // 0 amount
        },
      ],
      pricingMode: "tax_exclusive",
    });

    // Voided contributes 0 gross, comped contributes 5000 gross but 5000 discount
    expect(result.subtotalPaise).toBe(35000);
    expect(result.discountPaise).toBe(5000);
    expect(result.discountedSubtotalPaise).toBe(30000);
    // Tax only on active net: 5% of 30000 = 1500
    expect(result.taxTotalPaise).toBe(1500);
    expect(result.totalPaise).toBe(31500);
  });

  it("calculates tax-inclusive pricing correctly (Tech_6.1.3)", () => {
    // 1 x Biryani = Rs 210.00 inclusive of 5% tax
    // Formula: price x rate / (10000 + rate)
    // 21000 x 500 / 10500 = 1000 paise tax (₹10.00)
    // Net = 20000 paise (₹200.00)
    const result = calculateBill({
      lines: [
        {
          id: "1",
          itemName: "Biryani",
          variantName: "Regular",
          quantity: 1,
          unitPricePaise: 21000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
      ],
      pricingMode: "tax_inclusive",
    });

    expect(result.subtotalPaise).toBe(21000);
    expect(result.discountedSubtotalPaise).toBe(21000);
    expect(result.taxTotalPaise).toBe(1000);
    expect(result.taxBreakup[0]!.taxablePaise).toBe(20000);
    expect(result.taxBreakup[0]!.taxPaise).toBe(1000);
    expect(result.totalPaise).toBe(21000);
  });

  describe("service charge in tax-inclusive mode (issue #51)", () => {
    const biryani = {
      id: "1",
      itemName: "Biryani",
      variantName: "Regular",
      quantity: 1,
      unitPricePaise: 21000, // Rs 210.00 including 5% GST
      modifiersPricePaise: 0,
      taxRateName: "GST 5%",
      taxRateBp: 500,
    };

    it("adds GST on a taxable service charge on top of the price", () => {
      const result = calculateBill({
        lines: [biryani],
        pricingMode: "tax_inclusive",
        serviceCharge: { enabled: true, rateBp: 1000, taxable: true }, // 10% of 21000 = 2100
      });

      expect(result.serviceChargePaise).toBe(2100);
      // 1000 inside the price, plus 5% of the 2100 charge.
      expect(result.taxTotalPaise).toBe(1105);
      expect(result.taxBreakup[0]!.taxablePaise).toBe(20000 + 2100);
      expect(result.taxBreakup[0]!.taxPaise).toBe(1105);
      // 21000 + 2100 + 105, rounded to the rupee.
      expect(result.totalPaise - result.roundOffPaise).toBe(23205);
      expect(result.totalPaise % 100).toBe(0);
    });

    it("charges no tax on the service charge when it is not taxable", () => {
      const result = calculateBill({
        lines: [biryani],
        pricingMode: "tax_inclusive",
        serviceCharge: { enabled: true, rateBp: 1000, taxable: false },
      });

      expect(result.taxTotalPaise).toBe(1000);
      expect(result.totalPaise - result.roundOffPaise).toBe(21000 + 2100);
    });

    it("keeps net sales (total - round-off - service charge - tax) equal to the price without tax", () => {
      const result = calculateBill({
        lines: [biryani],
        pricingMode: "tax_inclusive",
        serviceCharge: { enabled: true, rateBp: 1000, taxable: true },
      });

      const net =
        result.totalPaise - result.roundOffPaise - result.serviceChargePaise - result.taxTotalPaise;
      expect(net).toBe(20000);
    });
  });

  it("spreads bill discount proportionally across multiple tax rates using largest remainder", () => {
    // Item 1: 5% tax, Rs 100.00 (10000)
    // Item 2: 18% tax, Rs 200.00 (20000)
    // Bill discount: Rs 30.00 (3000)
    // Total gross = 30000. Ratio: 1/3 to Item 1 (1000), 2/3 to Item 2 (2000).
    const result = calculateBill({
      lines: [
        {
          id: "1",
          itemName: "Food Item",
          variantName: "Plate",
          quantity: 1,
          unitPricePaise: 10000,
          modifiersPricePaise: 0,
          taxRateName: "GST 5%",
          taxRateBp: 500,
        },
        {
          id: "2",
          itemName: "Beverage",
          variantName: "Bottle",
          quantity: 1,
          unitPricePaise: 20000,
          modifiersPricePaise: 0,
          taxRateName: "GST 18%",
          taxRateBp: 1800,
        },
      ],
      billDiscount: { type: "amount", amountPaise: 3000 },
      pricingMode: "tax_exclusive",
    });

    expect(result.discountPaise).toBe(3000);
    expect(result.lines[0]!.discountPaise).toBe(1000);
    expect(result.lines[0]!.netPaise).toBe(9000);
    expect(result.lines[1]!.discountPaise).toBe(2000);
    expect(result.lines[1]!.netPaise).toBe(18000);

    // Tax 1: 5% of 9000 = 450
    // Tax 2: 18% of 18000 = 3240
    expect(result.taxTotalPaise).toBe(3690);
    expect(result.discountedSubtotalPaise).toBe(27000);
    // Total before roundoff = 27000 + 3690 = 30690 -> roundoff +10 -> 30700
    expect(result.roundOffPaise).toBe(10);
    expect(result.totalPaise).toBe(30700);
  });
});
