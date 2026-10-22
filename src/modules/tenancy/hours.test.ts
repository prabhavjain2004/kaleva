import { describe, expect, it } from "vitest";
import { describeInterval, isOpenAt, isOpenAtMinute, validateHours, type HoursInterval } from "./hours";

const everyDay = (opensAt: string, closesAt: string): HoursInterval[] =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt, closesAt }));

describe("opening hours (Tech_2.2.2)", () => {
  it("is open inside an interval and closed outside", () => {
    const h = everyDay("09:00", "23:00");
    expect(isOpenAtMinute(h, 3, 9 * 60)).toBe(true);
    expect(isOpenAtMinute(h, 3, 22 * 60 + 59)).toBe(true);
    expect(isOpenAtMinute(h, 3, 23 * 60)).toBe(false);
    expect(isOpenAtMinute(h, 3, 8 * 60 + 59)).toBe(false);
  });
  it("supports split shifts", () => {
    const h: HoursInterval[] = [
      { weekday: 1, opensAt: "11:00", closesAt: "15:00" },
      { weekday: 1, opensAt: "18:00", closesAt: "23:00" },
    ];
    expect(isOpenAtMinute(h, 1, 12 * 60)).toBe(true);
    expect(isOpenAtMinute(h, 1, 16 * 60)).toBe(false);
    expect(isOpenAtMinute(h, 1, 19 * 60)).toBe(true);
  });
  it("lets an interval run past midnight, including Sunday night into Monday", () => {
    const h: HoursInterval[] = [
      { weekday: 5, opensAt: "18:00", closesAt: "01:00" },
      { weekday: 7, opensAt: "20:00", closesAt: "02:00" },
    ];
    expect(isOpenAtMinute(h, 5, 23 * 60)).toBe(true);
    expect(isOpenAtMinute(h, 6, 0 * 60 + 30)).toBe(true);
    expect(isOpenAtMinute(h, 6, 1 * 60)).toBe(false);
    expect(isOpenAtMinute(h, 1, 1 * 60)).toBe(true); // Sunday night runs into Monday
    expect(isOpenAtMinute(h, 1, 2 * 60)).toBe(false);
  });
  it("computes in the outlet's timezone", () => {
    const h = everyDay("09:00", "23:00");
    // 04:00 UTC is 09:30 in Kolkata (open) and 04:00 in UTC (closed).
    const instant = new Date("2026-03-04T04:00:00Z");
    expect(isOpenAt(h, instant, "Asia/Kolkata")).toBe(true);
    expect(isOpenAt(h, instant, "UTC")).toBe(false);
  });
  it("treats an outlet with no hours as always open", () => {
    expect(isOpenAt([], new Date(), "Asia/Kolkata")).toBe(true);
  });
  it("accepts good hours and reports overlaps and empty intervals", () => {
    expect(validateHours(everyDay("09:00", "23:00"))).toEqual([]);
    expect(validateHours([{ weekday: 1, opensAt: "09:00", closesAt: "09:00" }])).toHaveLength(1);
    expect(
      validateHours([
        { weekday: 2, opensAt: "10:00", closesAt: "15:00" },
        { weekday: 2, opensAt: "14:00", closesAt: "20:00" },
      ]).length,
    ).toBeGreaterThan(0);
    // A late shift that runs into the next day's morning shift overlaps it.
    expect(
      validateHours([
        { weekday: 3, opensAt: "20:00", closesAt: "03:00" },
        { weekday: 4, opensAt: "02:00", closesAt: "10:00" },
      ]).length,
    ).toBeGreaterThan(0);
    expect(validateHours([{ weekday: 9, opensAt: "09:00", closesAt: "10:00" }])).toHaveLength(1);
    expect(validateHours([{ weekday: 1, opensAt: "9am", closesAt: "10:00" }])).toHaveLength(1);
  });
  it("describes an interval in plain words", () => {
    expect(describeInterval({ weekday: 1, opensAt: "09:00", closesAt: "23:00" })).toBe("9:00 am to 11:00 pm");
    expect(describeInterval({ weekday: 1, opensAt: "18:00", closesAt: "01:00" })).toBe("6:00 pm to 1:00 am next day");
    expect(describeInterval({ weekday: 1, opensAt: "00:00", closesAt: "12:00" })).toBe("12:00 am to 12:00 pm");
  });
});
