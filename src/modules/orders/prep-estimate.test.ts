import { describe, expect, it } from "vitest";
import { isTicketLate, orderEstimateMinutes, readyHint } from "./prep-estimate";

const t0 = new Date("2026-11-02T12:00:00.000Z");
const after = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

describe("orderEstimateMinutes (issue #78)", () => {
  it("has no estimate for no lines or for lines without minutes", () => {
    expect(orderEstimateMinutes([])).toBeNull();
    expect(orderEstimateMinutes([{ prepMinutes: null }, {}])).toBeNull();
  });

  it("never shows zero minutes", () => {
    expect(orderEstimateMinutes([{ prepMinutes: 0 }])).toBeNull();
    expect(orderEstimateMinutes([{ prepMinutes: 0 }, { prepMinutes: null }])).toBeNull();
  });

  it("uses the one value there is", () => {
    expect(orderEstimateMinutes([{ prepMinutes: 12 }, { prepMinutes: null }])).toBe(12);
  });

  it("uses the largest of several, because the counters work at the same time", () => {
    expect(orderEstimateMinutes([{ prepMinutes: 10 }, { prepMinutes: 20 }, { prepMinutes: 5 }])).toBe(20);
  });
});

describe("readyHint (issue #78)", () => {
  const base = { estimateMinutes: 20, confirmedAt: t0 };

  it("says what is left of the estimate, counted from when it was confirmed", () => {
    expect(readyHint({ ...base, status: "confirmed", now: t0 })).toEqual({ kind: "usually", minutes: 20 });
    expect(readyHint({ ...base, status: "in_preparation", now: after(5) })).toEqual({ kind: "usually", minutes: 15 });
    expect(readyHint({ ...base, status: "in_preparation", now: after(19.5) })).toEqual({ kind: "usually", minutes: 1 });
  });

  it("says Almost ready once past the estimate, never a negative countdown", () => {
    expect(readyHint({ ...base, status: "in_preparation", now: after(20) })).toEqual({ kind: "almost" });
    expect(readyHint({ ...base, status: "in_preparation", now: after(45) })).toEqual({ kind: "almost" });
  });

  it("says nothing without an estimate, before confirmation, or once ready", () => {
    expect(readyHint({ ...base, estimateMinutes: null, status: "confirmed", now: t0 })).toBeNull();
    expect(readyHint({ ...base, status: "pending_confirmation", now: t0 })).toBeNull();
    expect(readyHint({ ...base, status: "ready", now: after(5) })).toBeNull();
    expect(readyHint({ ...base, confirmedAt: null, status: "confirmed", now: t0 })).toBeNull();
  });
});

describe("isTicketLate (issue #78)", () => {
  const base = { estimateMinutes: 15, acceptedAt: t0 };

  it("is not late before or at the estimate, and late after it", () => {
    expect(isTicketLate({ ...base, now: after(14) })).toBe(false);
    expect(isTicketLate({ ...base, now: after(15) })).toBe(false);
    expect(isTicketLate({ ...base, now: after(15.1) })).toBe(true);
  });

  it("is never late without an estimate or a start time", () => {
    expect(isTicketLate({ ...base, estimateMinutes: null, now: after(120) })).toBe(false);
    expect(isTicketLate({ ...base, acceptedAt: null, now: after(120) })).toBe(false);
  });
});
