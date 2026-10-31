import { describe, expect, it } from "vitest";
import { dueNotices, mandateCap } from "./notice-rules";
import { buildBranchAccess } from "./access";
import { BILLING_DEFAULTS, parseBillingConfig, serializeConfig } from "./config";
import {
  applyPromo,
  continueFrom,
  normalisePromoCode,
  quoteLines,
  totalsOf,
  type PromoRule,
  type QuoteLineInput,
} from "./pricing";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-10T10:00:00Z");

const line = (over: Partial<QuoteLineInput>): QuoteLineInput => ({
  branchId: "b1",
  branchName: "Main",
  productId: "core",
  productSlug: "kaleva-pos",
  productName: "Kaleva POS",
  kind: "core",
  durationDays: 30,
  unitPricePaise: 49900,
  paidThrough: null,
  trialEndsAt: null,
  coreEndsAt: null,
  ...over,
});

describe("continueFrom: paying early never shortens anything", () => {
  it("starts now when nothing is running", () => {
    expect(continueFrom(now, null, null).getTime()).toBe(now.getTime());
  });
  it("continues from the end of paid time that is still running", () => {
    const end = new Date(now.getTime() + 5 * DAY);
    expect(continueFrom(now, end, null).getTime()).toBe(end.getTime());
  });
  it("keeps the days left of a running trial", () => {
    const trial = new Date(now.getTime() + 9 * DAY);
    expect(continueFrom(now, null, trial).getTime()).toBe(trial.getTime());
  });
  it("starts now when the paid time already ended", () => {
    expect(continueFrom(now, new Date(now.getTime() - DAY), null).getTime()).toBe(now.getTime());
  });
});

describe("quoteLines", () => {
  it("prices outlets per outlet: 1, 2 and 5 outlets of 499 for 30 days", () => {
    for (const n of [1, 2, 5]) {
      const lines = quoteLines(
        Array.from({ length: n }, (_, i) => line({ branchId: `b${i}` })),
        now,
        true,
      );
      expect(totalsOf(lines).totalPaise).toBe(49900 * n);
    }
  });

  it("adds exactly the chosen number of days", () => {
    const [l] = quoteLines([line({ durationDays: 90, unitPricePaise: 149700 })], now, true);
    expect(l!.days).toBe(90);
    expect(l!.newPaidThrough.getTime()).toBe(now.getTime() + 90 * DAY);
  });

  it("lines an add-on up with the core subscription that is already running, at the same daily rate", () => {
    const coreEnds = new Date(now.getTime() + 10 * DAY);
    const [addon] = quoteLines(
      [line({ kind: "addon", productId: "inv", productSlug: "inventory", productName: "Inventory", unitPricePaise: 9900, coreEndsAt: coreEnds })],
      now,
      true,
    );
    expect(addon!.aligned).toBe(true);
    expect(addon!.days).toBe(10);
    expect(addon!.amountPaise).toBe(Math.ceil((9900 * 10) / 30));
    expect(addon!.newPaidThrough.getTime()).toBe(coreEnds.getTime());
  });

  it("lines an add-on up with a core subscription bought in the same checkout", () => {
    const lines = quoteLines(
      [
        line({ paidThrough: new Date(now.getTime() + 4 * DAY) }),
        line({ kind: "addon", productId: "inv", productSlug: "inventory", productName: "Inventory", unitPricePaise: 9900 }),
      ],
      now,
      true,
    );
    const [core, addon] = lines;
    expect(core!.newPaidThrough.getTime()).toBe(now.getTime() + 34 * DAY);
    expect(addon!.days).toBe(34);
    expect(addon!.newPaidThrough.getTime()).toBe(core!.newPaidThrough.getTime());
  });

  it("charges a full period when lining up is switched off", () => {
    const coreEnds = new Date(now.getTime() + 10 * DAY);
    const [addon] = quoteLines(
      [line({ kind: "addon", productId: "inv", productSlug: "inventory", productName: "Inventory", unitPricePaise: 9900, coreEndsAt: coreEnds })],
      now,
      false,
    );
    expect(addon!.aligned).toBe(false);
    expect(addon!.amountPaise).toBe(9900);
  });

  it("does not shrink an add-on that already runs past the core subscription", () => {
    const [addon] = quoteLines(
      [
        line({
          kind: "addon",
          productId: "inv",
          productSlug: "inventory",
          productName: "Inventory",
          unitPricePaise: 9900,
          paidThrough: new Date(now.getTime() + 20 * DAY),
          coreEndsAt: new Date(now.getTime() + 10 * DAY),
        }),
      ],
      now,
      true,
    );
    expect(addon!.aligned).toBe(false);
    expect(addon!.days).toBe(30);
  });
});

describe("applyPromo", () => {
  const promo = (over: Partial<PromoRule> = {}): PromoRule => ({
    id: "p1",
    code: "KALEVA20",
    discountType: "percent",
    percentBp: 2000,
    amountPaise: null,
    productSlugs: [],
    firstPaymentOnly: false,
    validFrom: null,
    validUntil: null,
    maxRedemptions: null,
    perOrgLimit: 1,
    active: true,
    ...over,
  });
  const history = { paidPayments: 0, orgRedemptions: 0, totalRedemptions: 0 };
  const base = () =>
    quoteLines(
      [
        line({}),
        line({ branchId: "b2" }),
        line({ kind: "addon", productId: "inv", productSlug: "inventory", productName: "Inventory", unitPricePaise: 9900 }),
      ],
      now,
      false,
    );

  it("takes a percentage off and shows original, discount and payable", () => {
    const out = applyPromo(base(), promo(), history, now);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const t = totalsOf(out.lines);
    expect(t.listTotalPaise).toBe(49900 * 2 + 9900);
    expect(t.discountPaise).toBe(Math.floor((t.listTotalPaise * 2000) / 10_000));
    expect(t.totalPaise).toBe(t.listTotalPaise - t.discountPaise);
    expect(out.lines.reduce((s, l) => s + l.discountPaise, 0)).toBe(t.discountPaise);
  });

  it("applies a fixed amount only to the products it covers and never below zero", () => {
    const out = applyPromo(base(), promo({ discountType: "amount", percentBp: null, amountPaise: 500_000, productSlugs: ["inventory"] }), history, now);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.discountPaise).toBe(9900);
    expect(totalsOf(out.lines).totalPaise).toBe(49900 * 2);
  });

  it("refuses an expired, not-yet-valid, inactive, used-up or already-used code, in plain words", () => {
    expect(applyPromo(base(), promo({ validUntil: new Date(now.getTime() - 1) }), history, now)).toMatchObject({ ok: false, message: expect.stringMatching(/expired/) });
    expect(applyPromo(base(), promo({ validFrom: new Date(now.getTime() + DAY) }), history, now)).toMatchObject({ ok: false, message: expect.stringMatching(/not valid yet/) });
    expect(applyPromo(base(), promo({ active: false }), history, now).ok).toBe(false);
    expect(applyPromo(base(), promo({ maxRedemptions: 5 }), { ...history, totalRedemptions: 5 }, now).ok).toBe(false);
    expect(applyPromo(base(), promo(), { ...history, orgRedemptions: 1 }, now).ok).toBe(false);
  });

  it("limits a first-payment code to restaurants that have not paid", () => {
    expect(applyPromo(base(), promo({ firstPaymentOnly: true }), history, now).ok).toBe(true);
    expect(applyPromo(base(), promo({ firstPaymentOnly: true }), { ...history, paidPayments: 1 }, now).ok).toBe(false);
  });

  it("refuses a code that does not cover anything being bought", () => {
    expect(applyPromo(base(), promo({ productSlugs: ["crm"] }), history, now).ok).toBe(false);
  });

  it("matches codes without caring about case or spaces", () => {
    expect(normalisePromoCode(" kaleva 20 ")).toBe("KALEVA20");
  });
});

describe("billing settings", () => {
  it("falls back to the starting values for anything not saved", () => {
    expect(parseBillingConfig([])).toEqual(BILLING_DEFAULTS);
    expect(BILLING_DEFAULTS.trialDays).toBe(14);
    expect(BILLING_DEFAULTS.graceHours).toBe(24);
  });
  it("round-trips what a Super Admin saves, and ignores a corrupt value", () => {
    const saved = { ...BILLING_DEFAULTS, trialDays: 21, graceHours: 48, reminderDays: [10, 2], trialAddons: [], addonAlignWithCore: false };
    const rows = Object.entries(serializeConfig(saved)).map(([key, value]) => ({ key, value }));
    expect(parseBillingConfig(rows)).toEqual(saved);
    expect(parseBillingConfig([{ key: "billing.trial_days", value: "banana" }]).trialDays).toBe(14);
  });
});

describe("renewal notices", () => {
  const products = [{ id: "core", slug: "kaleva-pos", name: "Kaleva POS", kind: "core" as const, sellable: true, sortOrder: 0 }];
  const outlet = (paidThrough: string, nowIso: string) =>
    buildBranchAccess({
      branchId: "b1",
      branchName: "Main",
      products,
      rows: [{ branchId: "b1", productId: "core", source: "paid", trialEndsAt: null, paidThrough: new Date(paidThrough), cancelledAt: null }],
      overrides: new Map(),
      now: new Date(nowIso),
      graceHours: 24,
    });
  const cfg = { reminderDays: [7, 3], finalWarningHours: 6 };

  it("sends the reminder for the closest day reached, once per period", () => {
    const end = "2026-12-20T00:00:00Z";
    expect(dueNotices([outlet(end, "2026-12-10T00:00:00Z")], cfg, new Date("2026-12-10T00:00:00Z"))).toEqual([]);
    const seven = dueNotices([outlet(end, "2026-12-13T00:00:00Z")], cfg, new Date("2026-12-13T00:00:00Z"));
    expect(seven.map((n) => n.key)).toEqual([`reminder:7:${new Date(end).toISOString()}`]);
    const lateFirstLook = dueNotices([outlet(end, "2026-12-18T00:00:00Z")], cfg, new Date("2026-12-18T00:00:00Z"));
    expect(lateFirstLook).toHaveLength(1);
    expect(lateFirstLook[0]?.key).toContain("reminder:3:");
  });

  it("announces the deadline once the time has ended, and warns again near the end of the window", () => {
    const ended = "2026-12-10T00:00:00Z";
    const justAfter = dueNotices([outlet(ended, "2026-12-10T01:00:00Z")], cfg, new Date("2026-12-10T01:00:00Z"));
    expect(justAfter.map((n) => n.kind)).toEqual(["payment_overdue"]);
    expect(justAfter[0]?.deadline?.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    const nearEnd = dueNotices([outlet(ended, "2026-12-10T19:00:00Z")], cfg, new Date("2026-12-10T19:00:00Z"));
    expect(nearEnd.map((n) => n.kind)).toEqual(["payment_overdue", "final_warning"]);
  });

  it("says restricted mode has started once the window has closed", () => {
    const after = dueNotices([outlet("2026-12-10T00:00:00Z", "2026-12-12T00:00:00Z")], cfg, new Date("2026-12-12T00:00:00Z"));
    expect(after.map((n) => n.kind)).toEqual(["access_restricted"]);
  });
});

describe("mandateCap", () => {
  it("allows twice the monthly total with a floor", () => {
    expect(mandateCap(49900)).toBe(100_000);
    expect(mandateCap(200_000)).toBe(400_000);
  });
});
