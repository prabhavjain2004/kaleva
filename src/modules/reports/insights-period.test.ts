import { describe, expect, it } from "vitest";
import { MAX_PERIOD_DAYS, datesInRange, percentChange, resolvePeriod } from "./insights-period";

const TODAY = "2026-10-31";

describe("resolvePeriod", () => {
  it("covers today, yesterday, a week, 30 days and the month so far", () => {
    expect(resolvePeriod({ preset: "today" }, TODAY)).toMatchObject({ from: "2026-10-31", to: "2026-10-31", days: 1 });
    expect(resolvePeriod({ preset: "yesterday" }, TODAY)).toMatchObject({ from: "2026-10-30", to: "2026-10-30", days: 1 });
    expect(resolvePeriod({ preset: "7d" }, TODAY)).toMatchObject({ from: "2026-10-25", to: "2026-10-31", days: 7 });
    expect(resolvePeriod({ preset: "30d" }, TODAY)).toMatchObject({ from: "2026-10-02", to: "2026-10-31", days: 30 });
    expect(resolvePeriod({ preset: "month" }, TODAY)).toMatchObject({ from: "2026-10-01", to: "2026-10-31", days: 31 });
  });

  it("compares with the window of the same length right before", () => {
    expect(resolvePeriod({ preset: "7d" }, TODAY).previous).toEqual({ from: "2026-10-18", to: "2026-10-24" });
    expect(resolvePeriod({ preset: "today" }, TODAY).previous).toEqual({ from: "2026-10-30", to: "2026-10-30" });
    expect(resolvePeriod({ preset: "month" }, "2026-03-05").previous).toEqual({ from: "2026-02-24", to: "2026-02-28" });
  });

  it("accepts a custom window and keeps it when it is valid", () => {
    expect(resolvePeriod({ preset: "custom", from: "2026-09-01", to: "2026-09-10" }, TODAY)).toMatchObject({
      preset: "custom",
      from: "2026-09-01",
      to: "2026-09-10",
      days: 10,
    });
  });

  it("falls back to the last 7 days for anything unclear instead of failing", () => {
    const week = { preset: "7d", from: "2026-10-25", to: "2026-10-31" };
    expect(resolvePeriod({}, TODAY)).toMatchObject(week);
    expect(resolvePeriod({ preset: "nonsense" }, TODAY)).toMatchObject(week);
    expect(resolvePeriod({ preset: "custom", from: "2026-13-40", to: "2026-10-01" }, TODAY)).toMatchObject(week);
    expect(resolvePeriod({ preset: "custom", from: "2026-10-10", to: "2026-10-01" }, TODAY)).toMatchObject(week);
    expect(resolvePeriod({ preset: "custom", from: "2026-10-10" }, TODAY)).toMatchObject(week);
  });

  it("caps a long custom window at the most recent days", () => {
    const p = resolvePeriod({ preset: "custom", from: "2025-01-01", to: "2026-10-31" }, TODAY);
    expect(p.days).toBe(MAX_PERIOD_DAYS);
    expect(p.to).toBe("2026-10-31");
  });
});

describe("datesInRange and percentChange", () => {
  it("lists every date, oldest first", () => {
    expect(datesInRange("2026-02-27", "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });
  it("gives a change only when there is something to compare with", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(0, 100)).toBe(-100);
    expect(percentChange(10, 0)).toBeNull();
  });
});
