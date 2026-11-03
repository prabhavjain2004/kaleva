import type { ReservationStatus } from "./schema";

/**
 * Pure booking rules (issue #81): how long a booking holds a table, when two bookings clash, which moves a booking may make, and when
 * the floor shows a table as reserved. No database here, so the browser and the tests can use it too.
 */

/** A booking holds its table for this long unless staff say otherwise. */
export const DEFAULT_DURATION_MINUTES = 90;
export const MIN_DURATION_MINUTES = 15;
export const MAX_DURATION_MINUTES = 480;
/** The floor shows a table as Reserved from this long before the booking. */
export const RESERVED_MARK_LEAD_MINUTES = 30;
/** A booking cannot start more than this long ago when it is made. */
export const MAX_PAST_MINUTES = 30;
/** Or more than this far ahead. */
export const MAX_AHEAD_DAYS = 120;

const MINUTE_MS = 60_000;

/** Statuses that hold a table. A cancelled, no-show or completed booking frees it. */
export const HOLDING_STATUSES: readonly ReservationStatus[] = ["booked", "arrived", "seated"];

export function holdsTable(status: ReservationStatus): boolean {
  return HOLDING_STATUSES.includes(status);
}

/** Two time ranges clash when each starts before the other ends. Ranges that only touch (one ends as the next starts) do not clash. */
export function rangesOverlap(a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }): boolean {
  return a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime();
}

export function endsAtFor(startsAt: Date, durationMinutes: number): Date {
  return new Date(startsAt.getTime() + durationMinutes * MINUTE_MS);
}

/** Which statuses a booking may move to by hand. Seating has its own service because it opens a table session. */
export const MANUAL_MOVES: Record<ReservationStatus, readonly ReservationStatus[]> = {
  booked: ["arrived", "cancelled", "no_show"],
  arrived: ["cancelled", "no_show"],
  seated: ["completed"],
  completed: [],
  cancelled: [],
  no_show: [],
};

/** Statuses a booking may be seated from. */
export const SEATABLE: readonly ReservationStatus[] = ["booked", "arrived"];

/** True when the floor should mark the table as reserved: the booking is not yet seated and starts soon, or has started and has not ended. */
export function isReservedSoon(
  booking: { status: ReservationStatus; startsAt: Date; endsAt: Date },
  now: Date,
): boolean {
  if (booking.status !== "booked" && booking.status !== "arrived") return false;
  const from = booking.startsAt.getTime() - RESERVED_MARK_LEAD_MINUTES * MINUTE_MS;
  return now.getTime() >= from && now.getTime() < booking.endsAt.getTime();
}
