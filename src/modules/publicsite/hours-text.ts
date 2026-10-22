import { localClock } from "@/lib/time";
import { toMinutes, type HoursInterval } from "@/modules/tenancy";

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

export function openStatus(hours: readonly HoursInterval[], now: Date, timezone: string): OpenStatus {
  if (hours.length === 0) return { open: true, detail: "" };
  const { isoWeekday, minutes } = localClock(now, timezone);
  const yesterday = isoWeekday === 1 ? 7 : isoWeekday - 1;

  for (const i of hours) {
    const start = toMinutes(i.opensAt);
    const rawEnd = toMinutes(i.closesAt);
    const runsPastMidnight = rawEnd <= start;
    if (i.weekday === isoWeekday) {
      const end = runsPastMidnight ? 1440 : rawEnd;
      if (minutes >= start && minutes < end) return { open: true, detail: `Closes ${clock(i.closesAt)}` };
    }
    // Yesterday's late shift that runs into the small hours of today.
    if (i.weekday === yesterday && runsPastMidnight && minutes < rawEnd) {
      return { open: true, detail: `Closes ${clock(i.closesAt)}` };
    }
  }

  // Closed: find the next opening in the coming week.
  for (let offset = 0; offset <= 7; offset += 1) {
    const weekday = ((isoWeekday - 1 + offset) % 7) + 1;
    const todays = hours
      .filter((i) => i.weekday === weekday)
      .sort((a, b) => toMinutes(a.opensAt) - toMinutes(b.opensAt));
    const next = todays.find((i) => offset > 0 || toMinutes(i.opensAt) > minutes);
    if (next) {
      const when = offset === 0 ? "today" : offset === 1 ? "tomorrow" : (DAY_NAMES[weekday - 1] as string);
      return { open: false, detail: `Opens ${when} at ${clock(next.opensAt)}` };
    }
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
