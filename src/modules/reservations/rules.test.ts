import { describe, expect, it } from "vitest";
import {
  DEFAULT_DURATION_MINUTES,
  MANUAL_MOVES,
  RESERVED_MARK_LEAD_MINUTES,
  SEATABLE,
  endsAtFor,
  holdsTable,
  isReservedSoon,
  rangesOverlap,
} from "./rules";

const at = (hhmm: string) => new Date(`2026-11-03T${hhmm}:00.000Z`);

describe("rangesOverlap (issue #81)", () => {
  it("clashes when ranges share any time", () => {
    expect(rangesOverlap({ startsAt: at("19:00"), endsAt: at("20:30") }, { startsAt: at("20:00"), endsAt: at("21:30") })).toBe(true);
    expect(rangesOverlap({ startsAt: at("19:00"), endsAt: at("22:00") }, { startsAt: at("20:00"), endsAt: at("21:00") })).toBe(true);
  });

  it("does not clash when one ends exactly as the next starts, or they are apart", () => {
    expect(rangesOverlap({ startsAt: at("19:00"), endsAt: at("20:30") }, { startsAt: at("20:30"), endsAt: at("22:00") })).toBe(false);
    expect(rangesOverlap({ startsAt: at("12:00"), endsAt: at("13:30") }, { startsAt: at("20:00"), endsAt: at("21:30") })).toBe(false);
  });
});

describe("booking length and statuses", () => {
  it("holds a table for the default length", () => {
    expect(endsAtFor(at("19:00"), DEFAULT_DURATION_MINUTES).toISOString()).toBe("2026-11-03T20:30:00.000Z");
  });

  it("only booked, arrived and seated bookings hold a table", () => {
    expect(["booked", "arrived", "seated", "completed", "cancelled", "no_show"].map((s) => holdsTable(s as never))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it("lets a booking be seated only before it is seated or closed, and never moves a closed one", () => {
    expect(SEATABLE).toEqual(["booked", "arrived"]);
    expect(MANUAL_MOVES.completed).toEqual([]);
    expect(MANUAL_MOVES.cancelled).toEqual([]);
    expect(MANUAL_MOVES.no_show).toEqual([]);
    expect(MANUAL_MOVES.booked).not.toContain("seated");
    expect(MANUAL_MOVES.seated).toEqual(["completed"]);
  });
});

describe("isReservedSoon", () => {
  const booking = { status: "booked" as const, startsAt: at("19:00"), endsAt: at("20:30") };

  it("marks a table from thirty minutes before the booking until it ends", () => {
    expect(RESERVED_MARK_LEAD_MINUTES).toBe(30);
    expect(isReservedSoon(booking, at("18:29"))).toBe(false);
    expect(isReservedSoon(booking, at("18:30"))).toBe(true);
    expect(isReservedSoon(booking, at("19:45"))).toBe(true);
    expect(isReservedSoon(booking, at("20:30"))).toBe(false);
  });

  it("does not mark a table for a booking that is seated, cancelled or finished", () => {
    for (const status of ["seated", "completed", "cancelled", "no_show"] as const) {
      expect(isReservedSoon({ ...booking, status }, at("19:00"))).toBe(false);
    }
  });
});
