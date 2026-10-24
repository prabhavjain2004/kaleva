import { addDays, localClock, localDate, weekdayOfDate, DEFAULT_TIMEZONE } from "@/lib/time";

/**
 * Opening hours (Tech_2.2.2, UX_2.2.4). Several intervals per weekday. An interval whose close time is not after its
 * open time ends the next day, so "18:00 to 01:00" means open until 1:00 am the next morning. Weekday 1 is Monday.
 * Pure functions: the server computes open or closed in the outlet's timezone.
 */
export type HoursInterval = { weekday: number; opensAt: string; closesAt: string };

const MINUTES_PER_DAY = 1440;
const WEEK = 7 * MINUTES_PER_DAY;

export function toMinutes(time: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) throw new RangeError(`Not a time of day: ${time}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Start and end of an interval as minutes into the week (Monday 00:00 is 0). The end may run past the week. */
function span(i: HoursInterval): { start: number; end: number } {
  const start = (i.weekday - 1) * MINUTES_PER_DAY + toMinutes(i.opensAt);
  let end = (i.weekday - 1) * MINUTES_PER_DAY + toMinutes(i.closesAt);
  if (end <= start) end += MINUTES_PER_DAY;
  return { start, end };
}

export function isOpenAtMinute(intervals: readonly HoursInterval[], weekday: number, minutes: number): boolean {
  const now = (weekday - 1) * MINUTES_PER_DAY + minutes;
  return intervals.some((i) => {
    const { start, end } = span(i);
    // Check the interval as is and shifted by a week, for a Sunday night that runs into Monday morning.
    return (now >= start && now < end) || (now + WEEK >= start && now + WEEK < end);
  });
}

/** Open or closed right now in the outlet's timezone. With no hours set the outlet counts as always open. */
export function isOpenAt(
  intervals: readonly HoursInterval[],
  instant: Date,
  timezone: string = DEFAULT_TIMEZONE,
): boolean {
  if (intervals.length === 0) return true;
  const { isoWeekday, minutes } = localClock(instant, timezone);
  return isOpenAtMinute(intervals, isoWeekday, minutes);
}

/**
 * Special hours for one date (a festive night, a holiday). On that date they replace the weekly hours. `closed` means shut
 * all day. Otherwise a close time not after the open time ends the next morning, as in the weekly hours.
 */
export type SpecialDay = {
  date: string;
  closed: boolean;
  opensAt: string | null;
  closesAt: string | null;
  note: string | null;
};

/** Everything that decides whether an outlet is open. The "Open now" switch beats special hours, which beat the weekly hours. */
export type OpenSchedule = {
  weekly: readonly HoursInterval[];
  special: readonly SpecialDay[];
  forceOpen: boolean;
};

export type DayTimes = { opensAt: string; closesAt: string };

/** The times a date is open: its special hours if it has any, otherwise the weekly times of its weekday. */
export function timesForDate(schedule: Pick<OpenSchedule, "weekly" | "special">, date: string): DayTimes[] {
  const special = schedule.special.find((s) => s.date === date);
  if (special) return special.closed || !special.opensAt || !special.closesAt ? [] : [{ opensAt: special.opensAt, closesAt: special.closesAt }];
  const weekday = weekdayOfDate(date);
  return schedule.weekly.filter((i) => i.weekday === weekday).map((i) => ({ opensAt: i.opensAt, closesAt: i.closesAt }));
}

/** No weekly hours and nothing special on this date: the outlet is open all day (Tech_2.2.2). */
export function isOpenAllDay(schedule: Pick<OpenSchedule, "weekly" | "special">, date: string): boolean {
  return schedule.weekly.length === 0 && !schedule.special.some((s) => s.date === date);
}

/** The opening time that covers this moment, or null when closed or open all day. Looks at last night's late shift too. */
export function currentTimes(schedule: Pick<OpenSchedule, "weekly" | "special">, instant: Date, timezone: string): DayTimes | null {
  const date = localDate(instant, timezone);
  const { minutes } = localClock(instant, timezone);
  for (const t of timesForDate(schedule, date)) {
    const start = toMinutes(t.opensAt);
    const rawEnd = toMinutes(t.closesAt);
    const end = rawEnd <= start ? MINUTES_PER_DAY : rawEnd;
    if (minutes >= start && minutes < end) return t;
  }
  for (const t of timesForDate(schedule, addDays(date, -1))) {
    if (toMinutes(t.closesAt) <= toMinutes(t.opensAt) && minutes < toMinutes(t.closesAt)) return t;
  }
  return null;
}

/** Open or closed right now. The "Open now" switch wins, then special hours for today, then the weekly hours. */
export function isOpenNow(schedule: OpenSchedule, instant: Date, timezone: string = DEFAULT_TIMEZONE): boolean {
  if (schedule.forceOpen) return true;
  if (isOpenAllDay(schedule, localDate(instant, timezone))) return true;
  return currentTimes(schedule, instant, timezone) !== null;
}

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** True for a real calendar date written YYYY-MM-DD (rejects 2026-02-30). */
export function isValidDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const back = new Date(Date.UTC(y, mo - 1, d));
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d;
}

/** Rejects a bad date, and times that are missing, malformed or equal. A closed day carries no times. */
export function validateSpecialDay(day: SpecialDay): string | null {
  if (!isValidDate(day.date)) return "Choose a date.";
  if (day.closed) return null;
  if (!day.opensAt || !day.closesAt) return "Enter the opening and closing times.";
  try {
    if (toMinutes(day.opensAt) === toMinutes(day.closesAt)) return "Opening and closing times must differ.";
  } catch {
    return "Enter times like 18:00.";
  }
  return null;
}

export type HoursProblem = { weekday: number; message: string };

/** Rejects empty intervals and overlaps, including a late-night interval running into the next day's first one. */
export function validateHours(intervals: readonly HoursInterval[]): HoursProblem[] {
  const problems: HoursProblem[] = [];
  for (const i of intervals) {
    if (!Number.isInteger(i.weekday) || i.weekday < 1 || i.weekday > 7) {
      problems.push({ weekday: i.weekday, message: "Choose a day of the week." });
      continue;
    }
    let opens: number;
    let closes: number;
    try {
      opens = toMinutes(i.opensAt);
      closes = toMinutes(i.closesAt);
    } catch {
      problems.push({ weekday: i.weekday, message: "Enter times like 09:00." });
      continue;
    }
    if (opens === closes) problems.push({ weekday: i.weekday, message: "Opening and closing times must differ." });
  }
  if (problems.length > 0) return problems;
  const spans = intervals.map((i) => ({ i, ...span(i) }));
  for (let a = 0; a < spans.length; a++) {
    for (let b = a + 1; b < spans.length; b++) {
      const x = spans[a];
      const y = spans[b];
      if (!x || !y) continue;
      // The week is a circle: compare with the second interval shifted by -1, 0 and +1 weeks.
      const overlaps = [-WEEK, 0, WEEK].some((k) => x.start < y.end + k && y.start + k < x.end);
      if (overlaps) {
        problems.push({ weekday: y.i.weekday, message: "These times overlap another time on the same or the next day." });
      }
    }
  }
  return problems;
}

/** "9:00 am to 11:00 pm" or "6:00 pm to 1:00 am next day". */
export function describeInterval(i: HoursInterval): string {
  const fmt = (t: string) => {
    const mins = toMinutes(t);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  };
  const wraps = toMinutes(i.closesAt) <= toMinutes(i.opensAt);
  return `${fmt(i.opensAt)} to ${fmt(i.closesAt)}${wraps ? " next day" : ""}`;
}
