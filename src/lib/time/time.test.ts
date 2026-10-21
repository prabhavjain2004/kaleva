import { describe, expect, it } from "vitest";
import { businessDate, businessDayRange, localClock } from "./index";

describe("business day", () => {
  it("counts late-night trading toward the day it started", () => {
    // 01:30 IST on the 2nd is 20:00 UTC on the 1st
    expect(businessDate(new Date("2026-03-01T20:00:00Z"), "Asia/Kolkata", "04:00")).toBe(
      "2026-03-01",
    );
  });
  it("switches at the cut-off", () => {
    expect(businessDate(new Date("2026-03-01T22:30:00Z"), "Asia/Kolkata", "04:00")).toBe(
      "2026-03-02",
    );
    expect(businessDate(new Date("2026-03-01T22:29:00Z"), "Asia/Kolkata", "04:00")).toBe(
      "2026-03-01",
    );
  });
  it("uses the outlet timezone", () => {
    expect(businessDate(new Date("2026-03-01T23:30:00Z"), "UTC", "00:00")).toBe("2026-03-01");
    expect(businessDate(new Date("2026-03-01T23:30:00Z"), "Asia/Kolkata", "00:00")).toBe(
      "2026-03-02",
    );
  });
  it("gives the UTC range of a business date", () => {
    const { start, end } = businessDayRange("2026-03-02", "Asia/Kolkata", "04:00");
    expect(start.toISOString()).toBe("2026-03-01T22:30:00.000Z");
    expect(end.toISOString()).toBe("2026-03-02T22:30:00.000Z");
  });
  it("reports local clock and weekday", () => {
    const c = localClock(new Date("2026-03-01T20:00:00Z"), "Asia/Kolkata");
    expect(c.minutes).toBe(90);
    expect(c.isoWeekday).toBe(1);
  });
});
