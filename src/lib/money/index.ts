/**
 * Money helpers (Tech_0.7, Tech_6.1.1). All amounts are integer paise and all rates
 * are integer basis points (500 = 5%). Floating-point arithmetic is never used on
 * money. Percentages and rates are applied with half-up rounding (half away from
 * zero for negative amounts, so a refund mirrors the original charge exactly).
 */

export type Paise = number;
export type Bps = number;

export const BPS_DENOMINATOR = 10_000;

export function assertPaise(value: number, label = "amount"): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a whole number of paise, got ${value}`);
  }
  return value;
}

export function assertBps(value: number, label = "rate"): Bps {
  if (!Number.isSafeInteger(value) || value < 0 || value > BPS_DENOMINATOR * 10) {
    throw new RangeError(`${label} must be whole basis points between 0 and 100000, got ${value}`);
  }
  return value;
}

export function addPaise(...amounts: Paise[]): Paise {
  let total = 0;
  for (const a of amounts) total += assertPaise(a);
  return assertPaise(total, "sum");
}

export function subPaise(a: Paise, b: Paise): Paise {
  return assertPaise(assertPaise(a) - assertPaise(b), "difference");
}

/** Integer division rounding half away from zero. Denominator must be positive. */
export function divRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError("divRoundHalfUp needs integers and a positive denominator");
  }
  const sign = numerator < 0 ? -1 : 1;
  const abs = Math.abs(numerator);
  const quotient = Math.floor(abs / denominator);
  const remainder = abs - quotient * denominator;
  const rounded = remainder * 2 >= denominator ? quotient + 1 : quotient;
  return sign * rounded || 0;
}

/** amount × rate, rounded half-up. */
export function mulBps(amount: Paise, rate: Bps): Paise {
  assertPaise(amount);
  assertBps(rate);
  return divRoundHalfUp(amount * rate, BPS_DENOMINATOR);
}

/** amount × quantity. Quantities are whole numbers. */
export function mulQty(amount: Paise, quantity: number): Paise {
  assertPaise(amount);
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`quantity must be a non-negative whole number, got ${quantity}`);
  }
  return assertPaise(amount * quantity, "line amount");
}

/**
 * Tax contained in a tax-inclusive price: gross × rate / (10000 + rate), half-up
 * (Tech_6.1.3). Returns the tax and the net amount that remains.
 */
export function extractInclusiveTax(gross: Paise, rate: Bps): { tax: Paise; net: Paise } {
  assertPaise(gross);
  assertBps(rate);
  const tax = divRoundHalfUp(gross * rate, BPS_DENOMINATOR + rate);
  return { tax, net: gross - tax };
}

/**
 * Splits a total across weights so the parts add up exactly, using the
 * largest-remainder method (Tech_6.1.2). Ties go to the earlier index.
 */
export function allocate(total: Paise, weights: number[]): Paise[] {
  assertPaise(total);
  if (weights.length === 0) return [];
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new RangeError("weights must be non-negative whole numbers");
  }
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum === 0) {
    // Nothing to weigh by: give everything to the first part.
    return weights.map((_, i) => (i === 0 ? total : 0));
  }
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const shares = weights.map((w, index) => {
    const exact = abs * w;
    return { index, base: Math.floor(exact / weightSum), remainder: exact % weightSum };
  });
  let left = abs - shares.reduce((a, s) => a + s.base, 0);
  const order = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const s of order) {
    if (left <= 0) break;
    s.base += 1;
    left -= 1;
  }
  return shares.map((s) => sign * s.base || 0);
}

/** Splits a total into n near-equal parts that add up exactly. */
export function splitEvenly(total: Paise, parts: number): Paise[] {
  if (!Number.isSafeInteger(parts) || parts < 1) throw new RangeError("parts must be at least 1");
  return allocate(
    total,
    Array.from({ length: parts }, () => 1),
  );
}

/** Round-off to the nearest whole rupee: returns the adjustment to add (Tech_6.1.2 step 6). */
export function roundOffToRupee(total: Paise): Paise {
  assertPaise(total);
  return divRoundHalfUp(total, 100) * 100 - total;
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "₹1,23,456.50". Negative amounts keep a leading minus. */
export function formatInr(
  paise: Paise,
  options: { symbol?: boolean; trimZeroDecimals?: boolean } = {},
): string {
  assertPaise(paise);
  const { symbol = true, trimZeroDecimals = false } = options;
  const abs = Math.abs(paise);
  let body = inrFormatter.format(abs / 100);
  if (trimZeroDecimals && abs % 100 === 0) body = body.replace(/\.00$/, "");
  return `${paise < 0 ? "-" : ""}${symbol ? "₹" : ""}${body}`;
}

export const formatPaise = formatInr;

/** Parses what a person types ("120", "120.5", "1,200.50") into paise. Returns null when it is not a valid amount. */
export function parseRupees(input: string): Paise | null {
  const cleaned = input.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole = "0", frac = ""] = cleaned.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : null;
}
