import { localClock, DEFAULT_TIMEZONE } from "@/lib/time";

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
