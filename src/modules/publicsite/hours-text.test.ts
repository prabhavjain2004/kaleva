import { describe, expect, it } from "vitest";
import { describeWeek, openStatus } from "./hours-text";

const tz = "Asia/Kolkata";
const every = (opensAt: string, closesAt: string) => [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt, closesAt }));
// 2026-10-22 is a Thursday. 12:00 IST = 06:30Z.
const NOON = new Date("2026-10-22T06:30:00Z");

describe("openStatus (UX_4.3.1)", () => {
  it("counts an outlet with no hours as open and says nothing more", () => {
    expect(openStatus([], NOON, tz)).toEqual({ open: true, detail: "" });
  });
  it("says when it closes while open", () => {
    expect(openStatus(every("11:00", "23:00"), NOON, tz)).toEqual({ open: true, detail: "Closes 11:00 pm" });
  });
  it("says when it opens next, today or tomorrow or on a named day", () => {
    expect(openStatus(every("18:00", "23:00"), NOON, tz)).toEqual({ open: false, detail: "Opens today at 6:00 pm" });
    const evening = new Date("2026-10-22T18:30:00Z"); // 00:00 IST Friday... closed until Friday 6 pm
    expect(openStatus(every("18:00", "23:00"), evening, tz).detail).toBe("Opens today at 6:00 pm");
    const late = new Date("2026-10-22T17:45:00Z"); // 23:15 IST Thursday: closed, next is tomorrow
    expect(openStatus(every("18:00", "23:00"), late, tz)).toEqual({ open: false, detail: "Opens tomorrow at 6:00 pm" });
    const onlyMonday = [{ weekday: 1, opensAt: "09:00", closesAt: "17:00" }];
    expect(openStatus(onlyMonday, NOON, tz)).toEqual({ open: false, detail: "Opens Mon at 9:00 am" });
  });
  it("understands a late shift that runs past midnight", () => {
    const nightOwl = every("18:00", "02:00");
    const oneAm = new Date("2026-10-22T19:30:00Z"); // 01:00 IST Friday
    expect(openStatus(nightOwl, oneAm, tz)).toEqual({ open: true, detail: "Closes 2:00 am" });
    const threeAm = new Date("2026-10-22T21:30:00Z"); // 03:00 IST Friday
    expect(openStatus(nightOwl, threeAm, tz)).toEqual({ open: false, detail: "Opens today at 6:00 pm" });
  });
});

describe("describeWeek", () => {
  it("groups days that share the same times", () => {
    const hours = [...[1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: "11:00", closesAt: "23:00" })), ...[6, 7].map((weekday) => ({ weekday, opensAt: "09:00", closesAt: "23:30" }))];
    expect(describeWeek(hours)).toEqual([
      { days: "Mon to Fri", times: "11:00 am to 11:00 pm" },
      { days: "Sat and Sun", times: "9:00 am to 11:30 pm" },
    ]);
    expect(describeWeek(every("10:00", "22:00"))).toEqual([{ days: "Mon to Sun", times: "10:00 am to 10:00 pm" }]);
    expect(describeWeek([])).toEqual([]);
  });
  it("shows closed days and split shifts", () => {
    const hours = [
      { weekday: 1, opensAt: "08:00", closesAt: "11:00" },
      { weekday: 1, opensAt: "18:00", closesAt: "22:00" },
    ];
    const rows = describeWeek(hours);
    expect(rows[0]).toEqual({ days: "Mon", times: "8:00 am to 11:00 am, 6:00 pm to 10:00 pm" });
    expect(rows[1]).toEqual({ days: "Tue to Sun", times: "Closed" });
  });
});
