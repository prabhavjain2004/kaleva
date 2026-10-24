import { addDays, localClock, localDate, weekdayOfDate } from "@/lib/time";
import { currentTimes, isOpenAllDay, timesForDate, toMinutes, type HoursInterval, type SpecialDay } from "@/modules/tenancy";

/**
 * Open-or-closed wording for public pages (UX_4.3.1): "Open now · Closes 11:00 pm", "Closed · Opens today at 6:00 pm".
 * Pure functions over the outlet's hours, evaluated in the outlet's own timezone. With no hours set the outlet counts as
 * always open and says nothing more (Tech_2.2.2).
 */
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

function clock(time: string): string {
  const minutes = toMinutes(time);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const suffix = h < 12 ? "am" : "pm";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export type OpenStatus = { open: boolean; detail: string };

/**
 * `extras` carries special hours and the "Open now" switch. The switch wins, then special hours for a date, then the weekly
 * hours, which is the same order ordering uses to decide whether a guest can order.
 */
export function openStatus(
  hours: readonly HoursInterval[],
  now: Date,
  timezone: string,
  extras: { special?: readonly SpecialDay[]; forceOpen?: boolean } = {},
): OpenStatus {
  const schedule = { weekly: hours, special: extras.special ?? [] };
  if (extras.forceOpen) return { open: true, detail: "" };
  const today = localDate(now, timezone);
  if (isOpenAllDay(schedule, today)) return { open: true, detail: "" };
  const current = currentTimes(schedule, now, timezone);
  if (current) return { open: true, detail: `Closes ${clock(current.closesAt)}` };

  // Closed: find the next opening in the coming week.
  const { minutes } = localClock(now, timezone);
  for (let offset = 0; offset <= 7; offset += 1) {
    const date = addDays(today, offset);
    const when = offset === 0 ? "today" : offset === 1 ? "tomorrow" : (DAY_NAMES[weekdayOfDate(date) - 1] as string);
    // A date with no weekly hours and nothing special is open all day.
    if (offset > 0 && isOpenAllDay(schedule, date)) return { open: false, detail: `Opens ${when}` };
    const next = timesForDate(schedule, date)
      .sort((a, b) => toMinutes(a.opensAt) - toMinutes(b.opensAt))
      .find((t) => offset > 0 || toMinutes(t.opensAt) > minutes);
    if (next) return { open: false, detail: `Opens ${when} at ${clock(next.opensAt)}` };
  }
  return { open: false, detail: "" };
}

/** "Mon to Fri 11:00 am to 11:00 pm" lines for the hours block, grouping days that share the same times. */
export function describeWeek(hours: readonly HoursInterval[]): { days: string; times: string }[] {
  if (hours.length === 0) return [];
  const byDay = new Map<number, string>();
  for (let d = 1; d <= 7; d += 1) {
    const list = hours
      .filter((i) => i.weekday === d)
      .sort((a, b) => toMinutes(a.opensAt) - toMinutes(b.opensAt))
      .map((i) => `${clock(i.opensAt)} to ${clock(i.closesAt)}`);
    byDay.set(d, list.length > 0 ? list.join(", ") : "Closed");
  }
  const rows: { days: string; times: string }[] = [];
  let start = 1;
  for (let d = 2; d <= 8; d += 1) {
    if (d === 8 || byDay.get(d) !== byDay.get(start)) {
      const end = d - 1;
      const first = DAY_NAMES[start - 1] as string;
      const last = DAY_NAMES[end - 1] as string;
      rows.push({ days: start === end ? first : end - start === 1 ? `${first} and ${last}` : `${first} to ${last}`, times: byDay.get(start) as string });
      start = d;
    }
  }
  return rows;
}
