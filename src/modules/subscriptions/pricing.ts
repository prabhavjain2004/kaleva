import { DAY_MS } from "./access";

/**
 * Pricing for a subscription payment (PRD sections 2, 3, 4, 9). Pure functions, so every rule is tested without a database.
 * Money is integer paise. Prices are what the owner pays: Kaleva adds no GST.
 *
 * Time: a paid period is a number of days counted in exact 24-hour days from the later of now, the current paid-through
 * time and the end of a running trial. Paying early never shortens anything, and a trial's remaining days are kept.
 */

export type QuoteLineInput = {
  branchId: string;
  branchName: string;
  productId: string;
  productSlug: string;
  productName: string;
  kind: "core" | "addon";
  durationDays: number;
  /** Price for `durationDays` for one outlet, from the catalogue. */
  unitPricePaise: number;
  /** The outlet's current dates for this product, to continue from. */
  paidThrough: Date | null;
  trialEndsAt: Date | null;
  /** Until when the outlet's core subscription already runs (null if it is not live). Used to line up an add-on. */
  coreEndsAt: Date | null;
};

export type QuoteLine = {
  branchId: string;
  branchName: string;
  productId: string;
  productSlug: string;
  productName: string;
  kind: "core" | "addon";
  /** Days this line adds. Less than the chosen duration when an add-on is lined up with the core subscription. */
  days: number;
  listPricePaise: number;
  discountPaise: number;
  amountPaise: number;
  /** True when the days were shortened so the add-on ends together with the core subscription. */
  aligned: boolean;
  /** When the product will be paid through once this line is applied. */
  newPaidThrough: Date;
  /** For a lined-up add-on: the exact end of the core subscription it must finish with. Null otherwise. */
  alignedEnd: Date | null;
};

/** The instant a new purchase continues from: never before now, the current paid-through time or a running trial's end. */
export function continueFrom(now: Date, paidThrough: Date | null, trialEndsAt: Date | null): Date {
  return new Date(Math.max(now.getTime(), paidThrough?.getTime() ?? 0, trialEndsAt?.getTime() ?? 0));
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/**
 * Prices the lines. Core lines are first priced at the chosen duration. Each add-on is then charged only until its outlet's
 * core subscription ends when `alignWithCore` is on and that is sooner than a full period, at the same daily rate, so an
 * add-on bought part-way through a period does not outlive what the outlet has paid for.
 */
export function quoteLines(inputs: QuoteLineInput[], now: Date, alignWithCore: boolean): QuoteLine[] {
  const coreEnd = new Map<string, Date>();
  for (const l of inputs) {
    if (l.kind !== "core") continue;
    coreEnd.set(l.branchId, addDays(continueFrom(now, l.paidThrough, l.trialEndsAt), l.durationDays));
  }
  return inputs.map((l) => {
    const start = continueFrom(now, l.paidThrough, l.trialEndsAt);
    let days = l.durationDays;
    let aligned = false;
    let alignedEnd: Date | null = null;
    if (l.kind === "addon" && alignWithCore) {
      const end = coreEnd.get(l.branchId) ?? l.coreEndsAt;
      if (end && end.getTime() > start.getTime()) {
        const alignedDays = Math.ceil((end.getTime() - start.getTime()) / DAY_MS);
        if (alignedDays >= 1 && alignedDays !== l.durationDays) {
          days = alignedDays;
          aligned = true;
          alignedEnd = end;
        }
      }
    }
    const amount = days === l.durationDays ? l.unitPricePaise : Math.ceil((l.unitPricePaise * days) / l.durationDays);
    return {
      branchId: l.branchId,
      branchName: l.branchName,
      productId: l.productId,
      productSlug: l.productSlug,
      productName: l.productName,
      kind: l.kind,
      days,
      listPricePaise: amount,
      discountPaise: 0,
      amountPaise: amount,
      aligned,
      // A lined-up add-on ends exactly with the core subscription, not up to a day after it.
      newPaidThrough: alignedEnd ?? addDays(start, days),
      alignedEnd,
    };
  });
}

/** The promo code as stored, reduced to what the rules need. */
export type PromoRule = {
  id: string;
  code: string;
  discountType: "percent" | "amount";
  percentBp: number | null;
  amountPaise: number | null;
  productSlugs: string[];
  firstPaymentOnly: boolean;
  validFrom: Date | null;
  validUntil: Date | null;
  maxRedemptions: number | null;
  perOrgLimit: number;
  active: boolean;
};

export type PromoHistory = {
  /** Payments this restaurant has already paid. */
  paidPayments: number;
  /** Times this restaurant has used this code. */
  orgRedemptions: number;
  /** Times anyone has used this code. */
  totalRedemptions: number;
};

export type PromoOutcome =
  | { ok: true; lines: QuoteLine[]; discountPaise: number }
  | { ok: false; message: string };

/** Normalises what an owner typed: capitals, no spaces. */
export function normalisePromoCode(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/** Applies a promo code to priced lines, or says in plain words why it cannot be used. Never lets the total go below zero. */
export function applyPromo(lines: QuoteLine[], promo: PromoRule, history: PromoHistory, now: Date): PromoOutcome {
  if (!promo.active) return { ok: false, message: "This promo code is not valid." };
  if (promo.validFrom && now < promo.validFrom) return { ok: false, message: "This promo code is not valid yet." };
  if (promo.validUntil && now > promo.validUntil) return { ok: false, message: "This promo code has expired." };
  if (promo.maxRedemptions !== null && history.totalRedemptions >= promo.maxRedemptions) {
    return { ok: false, message: "This promo code has been used the most times it allows." };
  }
  if (history.orgRedemptions >= promo.perOrgLimit) {
    return { ok: false, message: "Your restaurant has already used this promo code." };
  }
  if (promo.firstPaymentOnly && history.paidPayments > 0) {
    return { ok: false, message: "This promo code is only for a first payment." };
  }
  const eligible = lines.filter((l) => promo.productSlugs.length === 0 || promo.productSlugs.includes(l.productSlug));
  if (eligible.length === 0) {
    return { ok: false, message: "This promo code does not apply to what you are buying." };
  }
  const eligibleTotal = eligible.reduce((sum, l) => sum + l.amountPaise, 0);
  const wanted =
    promo.discountType === "percent"
      ? Math.floor((eligibleTotal * (promo.percentBp ?? 0)) / 10_000)
      : Math.min(promo.amountPaise ?? 0, eligibleTotal);
  const discountTotal = Math.min(wanted, eligibleTotal);
  if (discountTotal <= 0) return { ok: false, message: "This promo code does not reduce this payment." };

  // Spread the discount over the eligible lines in proportion, and give any rounding left to the last one.
  let left = discountTotal;
  const eligibleIds = new Set(eligible.map((l) => `${l.branchId}:${l.productId}`));
  const lastKey = `${eligible[eligible.length - 1]!.branchId}:${eligible[eligible.length - 1]!.productId}`;
  const out = lines.map((l) => {
    const key = `${l.branchId}:${l.productId}`;
    if (!eligibleIds.has(key)) return l;
    const share = key === lastKey ? left : Math.min(left, Math.floor((discountTotal * l.amountPaise) / eligibleTotal));
    left -= share;
    return { ...l, discountPaise: share, amountPaise: l.listPricePaise - share };
  });
  return { ok: true, lines: out, discountPaise: discountTotal };
}

export function totalsOf(lines: QuoteLine[]): { listTotalPaise: number; discountPaise: number; totalPaise: number } {
  const listTotalPaise = lines.reduce((s, l) => s + l.listPricePaise, 0);
  const discountPaise = lines.reduce((s, l) => s + l.discountPaise, 0);
  return { listTotalPaise, discountPaise, totalPaise: listTotalPaise - discountPaise };
}
