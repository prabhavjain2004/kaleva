import { describe, expect, it } from "vitest";
import {
  describeInterval,
  isOpenAt,
  isOpenAtMinute,
  isOpenNow,
  isValidDate,
  validateHours,
  validateSpecialDay,
  type HoursInterval,
  type SpecialDay,
} from "./hours";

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

describe("special hours and the Open now switch", () => {
  const tz = "Asia/Kolkata";
  // 2026-10-22 is a Thursday. Kolkata is UTC+5:30, so 12:00 local is 06:30Z.
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);
  const weekly = everyDay("11:00", "23:00");
  const none: SpecialDay[] = [];

  it("falls back to the weekly hours when a date has nothing special", () => {
    const s = { weekly, special: none, forceOpen: false };
    expect(isOpenNow(s, at("2026-10-22", "12:00"), tz)).toBe(true);
    expect(isOpenNow(s, at("2026-10-22", "23:30"), tz)).toBe(false);
  });

  it("lets special hours replace the weekly hours on their date only", () => {
    const special: SpecialDay[] = [{ date: "2026-10-24", closed: false, opensAt: "18:00", closesAt: "03:00", note: null }];
    const s = { weekly, special, forceOpen: false };
    expect(isOpenNow(s, at("2026-10-24", "12:00"), tz)).toBe(false);
    expect(isOpenNow(s, at("2026-10-24", "23:30"), tz)).toBe(true);
    // The late finish runs into the next morning, which is a normal date again after it.
    expect(isOpenNow(s, at("2026-10-25", "02:00"), tz)).toBe(true);
    expect(isOpenNow(s, at("2026-10-25", "03:00"), tz)).toBe(false);
    expect(isOpenNow(s, at("2026-10-25", "12:00"), tz)).toBe(true);
    expect(isOpenNow(s, at("2026-10-23", "12:00"), tz)).toBe(true);
  });

  it("lets yesterday's late shift finish, but a date closed all day has no late shift of its own", () => {
    const nightOwl = everyDay("18:00", "02:00");
    const special: SpecialDay[] = [{ date: "2026-10-23", closed: true, opensAt: null, closesAt: null, note: null }];
    const s = { weekly: nightOwl, special, forceOpen: false };
    // 01:00 on the 23rd belongs to the 22nd's shift, which is still allowed to finish.
    expect(isOpenNow(s, at("2026-10-23", "01:00"), tz)).toBe(true);
    expect(isOpenNow(s, at("2026-10-23", "19:00"), tz)).toBe(false);
    // The 24th at 01:00 would be the 23rd's shift, which was closed.
    expect(isOpenNow(s, at("2026-10-24", "01:00"), tz)).toBe(false);
  });

  it("closes a date with no weekly hours when it is marked closed, and opens the others", () => {
    const special: SpecialDay[] = [{ date: "2026-10-22", closed: true, opensAt: null, closesAt: null, note: null }];
    const s = { weekly: [], special, forceOpen: false };
    expect(isOpenNow(s, at("2026-10-22", "12:00"), tz)).toBe(false);
    expect(isOpenNow(s, at("2026-10-23", "12:00"), tz)).toBe(true);
  });

  it("is open whatever the hours say while Open now is on", () => {
    const special: SpecialDay[] = [{ date: "2026-10-22", closed: true, opensAt: null, closesAt: null, note: null }];
    expect(isOpenNow({ weekly, special, forceOpen: true }, at("2026-10-22", "04:00"), tz)).toBe(true);
    expect(isOpenNow({ weekly, special, forceOpen: false }, at("2026-10-22", "04:00"), tz)).toBe(false);
  });

  it("reads the date in the outlet's time zone, not the server's", () => {
    // 22:00Z on the 22nd is 03:30 on the 23rd in Kolkata, but still the 22nd in New York.
    const special: SpecialDay[] = [{ date: "2026-10-23", closed: true, opensAt: null, closesAt: null, note: null }];
    const s = { weekly, special, forceOpen: false };
    const instant = new Date("2026-10-22T22:00:00Z");
    expect(isOpenNow(s, instant, "Asia/Kolkata")).toBe(false);
    expect(isOpenNow(s, instant, "America/New_York")).toBe(true);
  });

  it("checks a special day", () => {
    const day = (patch: Partial<SpecialDay>): SpecialDay => ({ date: "2026-10-24", closed: false, opensAt: "18:00", closesAt: "02:00", note: null, ...patch });
    expect(validateSpecialDay(day({}))).toBeNull();
    expect(validateSpecialDay(day({ closed: true, opensAt: null, closesAt: null }))).toBeNull();
    expect(validateSpecialDay(day({ date: "2026-02-30" }))).toMatch(/date/);
    expect(validateSpecialDay(day({ date: "24-10-2026" }))).toMatch(/date/);
    expect(validateSpecialDay(day({ closesAt: null }))).toMatch(/times/);
    expect(validateSpecialDay(day({ closesAt: "18:00" }))).toMatch(/differ/);
    expect(validateSpecialDay(day({ opensAt: "6pm" }))).toMatch(/like 18:00/);
    expect(isValidDate("2028-02-29")).toBe(true);
    expect(isValidDate("2027-02-29")).toBe(false);
  });
});
