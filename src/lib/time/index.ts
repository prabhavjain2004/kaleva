/**
 * Time helpers (Tech_0.7.6). Instants are stored in UTC. Display and business-day
 * logic use the outlet's IANA timezone. Business day = the local date after
 * subtracting the outlet's cut-off, so trading after midnight counts for the
 * day it started.
 */

export const DEFAULT_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_CUTOFF = "04:00";

type Parts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

export function isValidTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of an instant in a timezone. */
export function zonedParts(instant: Date, timeZone: string): Parts {
  const out: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out as unknown as Parts;
}

export function parseCutoff(cutoff: string): { hour: number; minute: number } {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(cutoff);
  if (!m) throw new RangeError(`cut-off must look like 04:00, got ${cutoff}`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

const pad = (n: number) => String(n).padStart(2, "0");

function ymd(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** The business date (YYYY-MM-DD) an instant belongs to for an outlet. */
export function businessDate(
  instant: Date,
  timeZone: string = DEFAULT_TIMEZONE,
  cutoff: string = DEFAULT_CUTOFF,
): string {
  const p = zonedParts(instant, timeZone);
  const { hour, minute } = parseCutoff(cutoff);
  // Treat the wall clock as UTC so subtracting the cut-off is plain arithmetic.
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return ymd(new Date(wall - (hour * 60 + minute) * 60_000));
}

/** Minutes since local midnight and ISO weekday (1 = Monday ... 7 = Sunday) in the outlet's timezone. */
export function localClock(
  instant: Date,
  timeZone: string = DEFAULT_TIMEZONE,
): { minutes: number; isoWeekday: number } {
  const p = zonedParts(instant, timeZone);
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return { minutes: p.hour * 60 + p.minute, isoWeekday: dow === 0 ? 7 : dow };
}

/** The local calendar date (YYYY-MM-DD) of an instant in a timezone. */
export function localDate(instant: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** ISO weekday (Monday is 1) of a YYYY-MM-DD date. */
export function weekdayOfDate(date: string): number {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function formatInZone(
  instant: Date,
  timeZone: string = DEFAULT_TIMEZONE,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone, ...options }).format(instant);
}

/** UTC instant for a local wall-clock time in a timezone (used for hours and daily boundaries). */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  // Correct the guess by the zone offset seen at that instant (two passes cover DST edges).
  let result = guess;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(new Date(result), timeZone);
    const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    result += guess - seen;
  }
  return new Date(result);
}

export function addDays(date: string, days: number): string {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  return ymd(new Date(Date.UTC(y, mo - 1, d) + days * 86_400_000));
}

/** Start and end instants (UTC) of a business date for an outlet. End is exclusive. */
export function businessDayRange(
  date: string,
  timeZone: string = DEFAULT_TIMEZONE,
  cutoff: string = DEFAULT_CUTOFF,
): { start: Date; end: Date } {
  return {
    start: zonedTimeToUtc(date, cutoff, timeZone),
    end: zonedTimeToUtc(addDays(date, 1), cutoff, timeZone),
  };
}
