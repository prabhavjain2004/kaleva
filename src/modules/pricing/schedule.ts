import { localClock } from "@/lib/time";
import type { ScheduleSet, ScheduleWindow } from "./types";

/**
 * Time-based menus (Tech_3.2.3). A window that runs past midnight spills into the next weekday:
 * "Fri 6 pm to 2 am" is on at Saturday 1 am. Evaluated in the outlet's timezone, both when the menu
 * is shown and when an order is checked.
 */
function windowMatches(w: ScheduleWindow, isoWeekday: number, minutes: number): boolean {
  const previous = isoWeekday === 1 ? 7 : isoWeekday - 1;
  if (w.startMinute < w.endMinute) {
    return w.days.includes(isoWeekday) && minutes >= w.startMinute && minutes < w.endMinute;
  }
  // Runs past midnight (or all day when start equals end).
  if (w.startMinute === w.endMinute) return w.days.includes(isoWeekday);
  return (
    (w.days.includes(isoWeekday) && minutes >= w.startMinute) ||
    (w.days.includes(previous) && minutes < w.endMinute)
  );
}

/** A set with no windows is always on. Otherwise any one window may match. */
export function scheduleSetActive(set: ScheduleSet, now: Date, timezone: string): boolean {
  if (set.length === 0) return true;
  const { isoWeekday, minutes } = localClock(now, timezone);
  return set.some((w) => windowMatches(w, isoWeekday, minutes));
}

/** Every applicable set must match: an item inside a Breakfast category must be inside both. */
export function schedulesActive(
  sets: readonly ScheduleSet[],
  now: Date,
  timezone: string,
): boolean {
  return sets.every((s) => scheduleSetActive(s, now, timezone));
}
