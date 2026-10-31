import { AppError } from "@/lib/errors";

/**
 * Net sales of one bill: what the food and drinks sold for, without tax, service charge or round-off (issue #51).
 * The bill total is `net + service charge + tax + round-off` when prices exclude tax. When prices include tax the tax is
 * already inside the net, and only the tax charged on top (on a taxable service charge) is added, so
 * `total - round-off - service charge - tax` is still the price without tax. One formula serves both pricing modes.
 */
export function billNetSalesPaise(bill: {
  totalPaise: number;
  roundOffPaise: number;
  serviceChargePaise: number;
  taxTotalPaise: number;
}): number {
  return Math.max(
    0,
    bill.totalPaise - bill.roundOffPaise - bill.serviceChargePaise - bill.taxTotalPaise,
  );
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isBusinessDateString(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

export function assertBusinessDate(value: string, field = "businessDate"): void {
  if (!isBusinessDateString(value)) {
    throw AppError.validation("Enter the date as year-month-day, for example 2026-04-17.", {
      [field]: ["Enter a valid date."],
    });
  }
}

/** Checks the optional `from` and `to` dates of a report. Both are business dates (YYYY-MM-DD), compared as text. */
export function assertReportRange(range: { from?: string; to?: string }): void {
  if (range.from !== undefined) assertBusinessDate(range.from, "from");
  if (range.to !== undefined) assertBusinessDate(range.to, "to");
  if (range.from && range.to && range.from > range.to) {
    throw AppError.validation("The start date is after the end date.", {
      from: ["Choose a start date on or before the end date."],
    });
  }
}
