import { addDays } from "@/lib/time";

/**
 * The time window of the stakeholder overview. Everything here is pure: dates are business dates (YYYY-MM-DD) and the
 * caller says what "today" is, so the same code serves any outlet timezone and is easy to test.
 */

export const PERIOD_PRESETS = ["today", "yesterday", "7d", "30d", "month", "custom"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom",
};

/** The longest window the overview reads, so one request stays cheap. */
export const MAX_PERIOD_DAYS = 92;
export const DEFAULT_PERIOD: PeriodPreset = "7d";

export type ResolvedPeriod = {
  preset: PeriodPreset;
  from: string;
  to: string;
  days: number;
  /** The window of the same length right before this one, for "compared with before". */
  previous: { from: string; to: string };
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string | undefined): value is string {
  if (!value || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** Every date from `from` to `to`, oldest first. */
export function datesInRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < MAX_PERIOD_DAYS + 1; d = addDays(d, 1), i++) out.push(d);
  return out;
}

/**
 * Turns what the address bar says into a window. Anything unclear falls back to the default instead of failing, because a
 * pasted or old link should still open a page. A custom window is capped at {@link MAX_PERIOD_DAYS} days, keeping the end.
 */
export function resolvePeriod(
  input: { preset?: string; from?: string; to?: string },
  today: string,
): ResolvedPeriod {
  const preset = (PERIOD_PRESETS as readonly string[]).includes(input.preset ?? "")
    ? (input.preset as PeriodPreset)
    : DEFAULT_PERIOD;
  let from = today;
  let to = today;
  let used: PeriodPreset = preset;
  switch (preset) {
    case "today":
      break;
    case "yesterday":
      from = to = addDays(today, -1);
      break;
    case "7d":
      from = addDays(today, -6);
      break;
    case "30d":
      from = addDays(today, -29);
      break;
    case "month":
      from = `${today.slice(0, 7)}-01`;
      break;
    case "custom":
      if (isRealDate(input.from) && isRealDate(input.to) && input.from <= input.to) {
        from = input.from;
        to = input.to;
      } else {
        used = DEFAULT_PERIOD;
        from = addDays(today, -6);
      }
      break;
  }
  if (daysBetween(from, to) > MAX_PERIOD_DAYS) from = addDays(to, -(MAX_PERIOD_DAYS - 1));
  const days = daysBetween(from, to);
  return { preset: used, from, to, days, previous: { from: addDays(from, -days), to: addDays(from, -1) } };
}

/** Change from `before` to `now` as a whole percent, or null when there was nothing before to compare with. */
export function percentChange(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) * 100) / before);
}
