import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { extractInclusiveTax } from "@/lib/money";
import { priceCart } from "./price-cart";
import { scheduleSetActive } from "./schedule";
import type { Cart, MenuItem, PricingMenu, PricingSettings } from "./types";

const THURSDAY_NOON_IST = new Date("2026-10-22T06:30:00Z");

const paneerTikka: MenuItem = {
  id: "item-tikka",
  name: "Paneer Tikka",
  published: true,
  hidden: false,
  available: true,
  schedules: [],
  taxRateBps: 500,
  stationKey: "tandoor",
  dietaryMark: "veg",
  variants: [
    { id: "v-half", name: "Half", pricePaise: 18000, available: true },
    { id: "v-full", name: "Full", pricePaise: 32000, available: true },
  ],
  modifierGroups: [
    {
      id: "g-dip",
      name: "Dips",
      minSelect: 0,
      maxSelect: 2,
      modifiers: [
        { id: "m-mint", name: "Mint chutney", priceDeltaPaise: 1000, available: true },
        { id: "m-garlic", name: "Garlic dip", priceDeltaPaise: 2000, available: true },
        { id: "m-gone", name: "Beetroot dip", priceDeltaPaise: 1500, available: false },
      ],
    },
  ],
};

const dal: MenuItem = {
  id: "item-dal",
  name: "Dal Makhani",
  published: true,
  hidden: false,
  available: true,
  schedules: [],
  taxRateBps: 500,
  stationKey: "kitchen",
  dietaryMark: "veg",
  variants: [{ id: "v-dal", name: "Regular", pricePaise: 22000, available: true }],
  modifierGroups: [
    {
      id: "g-spice",
      name: "Spice level",
      minSelect: 1,
      maxSelect: 1,
      modifiers: [
        { id: "m-mild", name: "Mild", priceDeltaPaise: 0, available: true },
        { id: "m-hot", name: "Hot", priceDeltaPaise: 0, available: true },
      ],
    },
  ],
};

const menu: PricingMenu = { items: [paneerTikka, dal] };

const base: PricingSettings = {
  timezone: "Asia/Kolkata",
  open: true,
  orderingEnabled: true,
  tableEnabled: true,
  pricesIncludeTax: false,
  serviceChargeBps: 0,
  serviceChargeTaxable: false,
};

const price = (cart: Cart, settings: Partial<PricingSettings> = {}, items = menu) =>
  priceCart(cart, items, { ...base, ...settings }, THURSDAY_NOON_IST);

const fullWithMint: Cart = {
  lines: [{ itemId: "item-tikka", variantId: "v-full", quantity: 2, modifierIds: ["m-mint"] }],
};

describe("golden totals", () => {
  it("adds tax on top when prices exclude tax", () => {
    const r = price(fullWithMint);
    expect(r.ok).toBe(true);
    expect(r.totals).toEqual({
      subtotalPaise: 66000,
      serviceChargePaise: 0,
      taxPaise: 3300,
      roundOffPaise: 0,
      totalPaise: 69300,
      taxIncluded: false,
    });
    const line = r.lines[0]!;
    expect(line).toMatchObject({
      itemName: "Paneer Tikka",
      variantName: "Full",
      unitPricePaise: 32000,
      unitTotalPaise: 33000,
      lineAmountPaise: 66000,
      taxRateBps: 500,
      taxPaise: 3300,
      taxIncluded: false,
      stationKey: "tandoor",
      dietaryMark: "veg",
    });
    expect(line.modifiers).toEqual([{ id: "m-mint", name: "Mint chutney", pricePaise: 1000 }]);
  });

  it("charges tax on a taxable service charge and rounds off to the rupee", () => {
    const r = price(fullWithMint, { serviceChargeBps: 1000, serviceChargeTaxable: true });
    expect(r.totals).toMatchObject({
      subtotalPaise: 66000,
      serviceChargePaise: 6600,
      taxPaise: 3630,
      roundOffPaise: -30,
      totalPaise: 76200,
    });
  });

  it("leaves a non-taxable service charge out of the tax", () => {
    const r = price(fullWithMint, { serviceChargeBps: 1000, serviceChargeTaxable: false });
    expect(r.totals).toMatchObject({
      serviceChargePaise: 6600,
      taxPaise: 3300,
      roundOffPaise: 0,
      totalPaise: 75900,
    });
  });

  it("extracts the tax already inside tax-inclusive prices", () => {
    const r = price(
      { lines: [{ itemId: "item-tikka", variantId: "v-half", quantity: 1 }] },
      { pricesIncludeTax: true },
    );
    expect(r.totals).toMatchObject({
      subtotalPaise: 18000,
      taxPaise: 857,
      totalPaise: 18000,
      taxIncluded: true,
    });
    expect(r.lines[0]).toMatchObject({ taxPaise: 857, taxIncluded: true });
  });

  it("adds a taxable service charge on top of inclusive prices", () => {
    const r = price(
      { lines: [{ itemId: "item-tikka", variantId: "v-half", quantity: 1 }] },
      { pricesIncludeTax: true, serviceChargeBps: 500, serviceChargeTaxable: true },
    );
    expect(r.totals).toMatchObject({
      serviceChargePaise: 900,
      taxPaise: 902,
      roundOffPaise: -45,
      totalPaise: 18900,
    });
  });

  it("shares the service charge across lines so the shares add up exactly", () => {
    const r = price(
      {
        lines: [
          { itemId: "item-tikka", variantId: "v-half", quantity: 1 },
          { itemId: "item-dal", variantId: "v-dal", quantity: 1, modifierIds: ["m-mild"] },
          { itemId: "item-tikka", variantId: "v-full", quantity: 3 },
        ],
      },
      { serviceChargeBps: 1000, serviceChargeTaxable: true },
    );
    expect(r.ok).toBe(true);
    expect(r.lines.reduce((s, l) => s + l.serviceChargeSharePaise, 0)).toBe(
      r.totals.serviceChargePaise,
    );
  });
});

describe("tampering", () => {
  it("never trusts a price sent with the cart", () => {
    const honest = price(fullWithMint);
    const tampered = price({
      lines: [
        {
          itemId: "item-tikka",
          variantId: "v-full",
          quantity: 2,
          modifierIds: ["m-mint"],
          expectedUnitPaise: 1,
        },
      ],
    });
    expect(tampered.ok).toBe(false);
    expect(tampered.issues.map((i) => i.code)).toEqual(["price_changed"]);
    expect(tampered.totals).toEqual(honest.totals);
  });

  it("accepts the price the customer was shown when it is still right", () => {
    const r = price({
      lines: [{ itemId: "item-tikka", variantId: "v-full", quantity: 1, expectedUnitPaise: 32000 }],
    });
    expect(r.ok).toBe(true);
  });

  it("rejects unknown, hidden and draft items without saying which", () => {
    const hidden = { ...paneerTikka, hidden: true };
    const draft = { ...dal, published: false };
    for (const items of [menu, { items: [hidden, draft] }]) {
      const r = price(
        {
          lines: [
            { itemId: "no-such-item", variantId: "v", quantity: 1 },
            { itemId: "item-tikka", variantId: "v-half", quantity: 1 },
            { itemId: "item-dal", variantId: "v-dal", quantity: 1, modifierIds: ["m-mild"] },
          ],
        },
        {},
        items,
      );
      expect(r.issues.some((i) => i.code === "item_unknown" && i.lineIndex === 0)).toBe(true);
    }
    const r = price(
      { lines: [{ itemId: "item-tikka", variantId: "v-half", quantity: 1 }] },
      {},
      { items: [hidden] },
    );
    expect(r.ok).toBe(false);
    expect(r.issues[0]?.code).toBe("item_unknown");
    expect(r.lines).toHaveLength(0);
  });

  it("rejects a variant that belongs to a different item", () => {
    const r = price({ lines: [{ itemId: "item-tikka", variantId: "v-dal", quantity: 1 }] });
    expect(r.issues.map((i) => i.code)).toEqual(["variant_unknown"]);
  });

  it("rejects an extra that belongs to a different item", () => {
    const r = price({
      lines: [{ itemId: "item-tikka", variantId: "v-half", quantity: 1, modifierIds: ["m-hot"] }],
    });
    expect(r.issues.map((i) => i.code)).toEqual(["extra_unknown"]);
  });
});

describe("validation", () => {
  const issuesFor = (cart: Cart, settings: Partial<PricingSettings> = {}, items = menu) =>
    price(cart, settings, items).issues.map((i) => i.code);
  const one = (extra: Partial<Cart["lines"][number]> = {}): Cart => ({
    lines: [{ itemId: "item-tikka", variantId: "v-half", quantity: 1, ...extra }],
  });

  it("rejects a sold-out item, size and extra", () => {
    expect(issuesFor(one(), {}, { items: [{ ...paneerTikka, available: false }] })).toEqual([
      "item_sold_out",
    ]);
    const sizeGone = {
      ...paneerTikka,
      variants: [{ ...paneerTikka.variants[0]!, available: false }],
    };
    expect(issuesFor(one(), {}, { items: [sizeGone] })).toEqual(["variant_sold_out"]);
    expect(issuesFor(one({ modifierIds: ["m-gone"] }))).toEqual(["extra_sold_out"]);
  });

  it("checks the schedule in the outlet's timezone", () => {
    const breakfast = {
      ...paneerTikka,
      schedules: [[{ days: [1, 2, 3, 4, 5, 6], startMinute: 7 * 60, endMinute: 11 * 60 }]],
    };
    // 12:00 in Kolkata on a Thursday: breakfast is over.
    expect(issuesFor(one(), {}, { items: [breakfast] })).toEqual(["item_outside_hours"]);
    const at = (iso: string) => priceCart(one(), { items: [breakfast] }, base, new Date(iso)).ok;
    expect(at("2026-10-22T04:30:00Z")).toBe(true); // 10:00 IST
    expect(at("2026-10-22T05:30:00Z")).toBe(false); // 11:00 IST: end is exclusive
    expect(at("2026-10-25T04:30:00Z")).toBe(false); // Sunday 10:00 IST
  });

  it("requires every schedule set that applies, such as a category and the item", () => {
    const both = {
      ...paneerTikka,
      schedules: [
        [{ days: [4], startMinute: 0, endMinute: 24 * 60 - 1 }],
        [{ days: [5], startMinute: 0, endMinute: 600 }],
      ],
    };
    expect(issuesFor(one(), {}, { items: [both] })).toEqual(["item_outside_hours"]);
  });

  it("enforces required, minimum and maximum extras", () => {
    const dalLine = (modifierIds: string[]): Cart => ({
      lines: [{ itemId: "item-dal", variantId: "v-dal", quantity: 1, modifierIds }],
    });
    expect(issuesFor(dalLine([]))).toEqual(["extras_too_few"]);
    expect(issuesFor(dalLine(["m-mild"]))).toEqual([]);
    expect(issuesFor(dalLine(["m-mild", "m-hot"]))).toEqual(["extras_too_many"]);
    expect(issuesFor(one({ modifierIds: ["m-mint", "m-garlic", "m-gone"] }))).toEqual([
      "extra_sold_out",
      "extras_too_many",
    ]);
  });

  it("rejects the same extra twice", () => {
    expect(issuesFor(one({ modifierIds: ["m-mint", "m-mint"] }))).toEqual(["extra_duplicate"]);
  });

  it.each([0, -1, 1.5, 21, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects quantity %s",
    (quantity) => {
      expect(issuesFor(one({ quantity }))).toContain("invalid_quantity");
    },
  );

  it("never multiplies an enormous quantity", () => {
    const r = price(one({ quantity: 607_132_977_952_726 }));
    expect(r.issues.map((i) => i.code)).toEqual(["invalid_quantity"]);
    expect(r.lines).toHaveLength(0);
    expect(r.totals.totalPaise).toBe(0);
  });

  it("accepts a plain note and rejects a long or control-character note", () => {
    expect(price(one({ note: "  less spicy  " })).lines[0]?.note).toBe("less spicy");
    expect(issuesFor(one({ note: "x".repeat(201) }))).toEqual(["invalid_note"]);
    expect(issuesFor(one({ note: "bad\u0000note" }))).toEqual(["invalid_note"]);
  });

  it("applies the outlet and table switches", () => {
    expect(issuesFor(one(), { open: false })).toEqual(["outlet_closed"]);
    expect(issuesFor(one(), { orderingEnabled: false })).toEqual(["ordering_off"]);
    expect(issuesFor(one(), { tableEnabled: false })).toEqual(["table_off"]);
    expect(issuesFor(one(), { tableEnabled: undefined })).toEqual([]);
  });

  it("rejects an empty cart and one with too many lines", () => {
    expect(issuesFor({ lines: [] })).toEqual(["cart_empty"]);
    const many: Cart = {
      lines: Array.from({ length: 51 }, () => ({
        itemId: "item-tikka",
        variantId: "v-half",
        quantity: 1,
      })),
    };
    expect(issuesFor(many)).toEqual(["too_many_lines"]);
  });

  it("still prices the lines it understands so the customer can see them", () => {
    const r = price({
      lines: [
        { itemId: "item-tikka", variantId: "v-half", quantity: 1 },
        { itemId: "no-such-item", variantId: "v", quantity: 1 },
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.lines.map((l) => l.lineIndex)).toEqual([0]);
    expect(r.totals.subtotalPaise).toBe(18000);
  });
});

describe("schedules", () => {
  const nightMenu = [{ days: [5], startMinute: 18 * 60, endMinute: 2 * 60 }];
  it("lets a window that passes midnight spill into the next weekday", () => {
    expect(scheduleSetActive(nightMenu, new Date("2026-10-23T13:00:00Z"), "Asia/Kolkata")).toBe(
      true,
    ); // Fri 18:30
    expect(scheduleSetActive(nightMenu, new Date("2026-10-23T19:30:00Z"), "Asia/Kolkata")).toBe(
      true,
    ); // Sat 01:00
    expect(scheduleSetActive(nightMenu, new Date("2026-10-23T21:30:00Z"), "Asia/Kolkata")).toBe(
      false,
    ); // Sat 03:00
    expect(scheduleSetActive(nightMenu, new Date("2026-10-24T13:00:00Z"), "Asia/Kolkata")).toBe(
      false,
    ); // Sat 18:30
  });
  it("treats an empty set as always on", () => {
    expect(scheduleSetActive([], THURSDAY_NOON_IST, "Asia/Kolkata")).toBe(true);
  });
});

describe("properties", () => {
  const settingsArb = fc.record({
    pricesIncludeTax: fc.boolean(),
    serviceChargeBps: fc.constantFrom(0, 250, 500, 1000, 1250),
    serviceChargeTaxable: fc.boolean(),
  });
  const lineArb = fc.oneof(
    fc.record({
      itemId: fc.constant("item-tikka"),
      variantId: fc.constantFrom("v-half", "v-full"),
      quantity: fc.integer({ min: 1, max: 20 }),
      modifierIds: fc.subarray(["m-mint", "m-garlic"], { maxLength: 2 }),
    }),
    fc.record({
      itemId: fc.constant("item-dal"),
      variantId: fc.constant("v-dal"),
      quantity: fc.integer({ min: 1, max: 20 }),
      modifierIds: fc.constantFrom(["m-mild"], ["m-hot"]),
    }),
  );
  const cartArb = fc.record({ lines: fc.array(lineArb, { minLength: 1, maxLength: 12 }) });

  it("totals add up from the lines and are whole rupees", () => {
    fc.assert(
      fc.property(cartArb, settingsArb, (cart, s) => {
        const r = price(cart, s);
        expect(r.ok).toBe(true);
        const sumLines = r.lines.reduce((a, l) => a + l.lineAmountPaise, 0);
        expect(r.totals.subtotalPaise).toBe(sumLines);
        expect(r.lines.reduce((a, l) => a + l.serviceChargeSharePaise, 0)).toBe(
          r.totals.serviceChargePaise,
        );
        expect(r.lines.reduce((a, l) => a + l.taxPaise, 0)).toBe(r.totals.taxPaise);
        // Tax inside the prices is not added again; tax outside them is.
        const includedTax = s.pricesIncludeTax
          ? r.lines.reduce(
              (a, l) => a + extractInclusiveTax(l.lineAmountPaise, l.taxRateBps).tax,
              0,
            )
          : 0;
        expect(r.totals.totalPaise - r.totals.roundOffPaise).toBe(
          r.totals.subtotalPaise + r.totals.serviceChargePaise + r.totals.taxPaise - includedTax,
        );
        expect(r.totals.totalPaise).toBeGreaterThanOrEqual(0);
        expect(r.totals.totalPaise % 100).toBe(0);
        expect(Math.abs(r.totals.roundOffPaise)).toBeLessThanOrEqual(50);
      }),
      { numRuns: 300 },
    );
  });

  it("gives the same answer for the same input and never changes the input", () => {
    fc.assert(
      fc.property(cartArb, settingsArb, (cart, s) => {
        const snapshot = JSON.stringify(cart);
        const a = price(cart, s);
        const b = price(cart, s);
        expect(a).toEqual(b);
        expect(JSON.stringify(cart)).toBe(snapshot);
      }),
      { numRuns: 100 },
    );
  });

  it("a tampered expected price can never change the totals", () => {
    fc.assert(
      fc.property(
        cartArb,
        settingsArb,
        fc.integer({ min: -5, max: 10_000_000 }),
        (cart, s, fake) => {
          const honest = price(cart, s);
          const tampered = price(
            { lines: cart.lines.map((l) => ({ ...l, expectedUnitPaise: fake })) },
            s,
          );
          expect(tampered.totals).toEqual(honest.totals);
          expect(tampered.lines).toEqual(honest.lines);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("random rubbish never throws and never produces a negative total", () => {
    const junkLine = fc.record({
      itemId: fc.oneof(fc.constant("item-tikka"), fc.string()),
      variantId: fc.oneof(fc.constant("v-half"), fc.string()),
      quantity: fc.oneof(fc.integer({ min: -3, max: 30 }), fc.double()),
      modifierIds: fc.array(fc.oneof(fc.constantFrom("m-mint", "m-gone", "m-hot"), fc.string()), {
        maxLength: 5,
      }),
      note: fc.option(fc.string({ maxLength: 300 }), { nil: undefined }),
    });
    fc.assert(
      fc.property(fc.array(junkLine, { maxLength: 60 }), settingsArb, (lines, s) => {
        const r = price({ lines }, s);
        expect(r.totals.totalPaise).toBeGreaterThanOrEqual(0);
        if (r.ok) expect(r.lines.length).toBe(lines.length);
      }),
      { numRuns: 1000 },
    );
  });
});
