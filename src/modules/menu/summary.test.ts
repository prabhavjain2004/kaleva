import { describe, expect, it } from "vitest";
import { stillAvailable } from "./availability";
import { describeDays, describeMinute, describeSelection, describeWindows } from "./summary";

describe("describeSelection (UX_3.2.1)", () => {
  it("says what customers must do in plain words", () => {
    expect(describeSelection({ minSelect: 1, maxSelect: 1 })).toBe("Required. Choose 1.");
    expect(describeSelection({ minSelect: 0, maxSelect: 3 })).toBe("Optional. Choose up to 3.");
    expect(describeSelection({ minSelect: 2, maxSelect: 4 })).toBe("Required. Choose 2 to 4.");
    expect(describeSelection({ minSelect: 0, maxSelect: null })).toBe(
      "Optional. Choose any number.",
    );
    expect(describeSelection({ minSelect: 2, maxSelect: null })).toBe(
      "Required. Choose at least 2.",
    );
  });
});

describe("schedule wording (UX_3.2.3)", () => {
  it("describes days and times", () => {
    expect(describeDays([1, 2, 3, 4, 5, 6])).toBe("Mon to Sat");
    expect(describeDays([1, 3, 5])).toBe("Mon, Wed and Fri");
    expect(describeDays([6, 7])).toBe("Sat and Sun");
    expect(describeDays([1, 2, 3, 4, 5, 6, 7])).toBe("Every day");
    expect(describeDays([2])).toBe("Tue");
    expect(describeMinute(0)).toBe("12:00 am");
    expect(describeMinute(420)).toBe("7:00 am");
    expect(describeMinute(720)).toBe("12:00 pm");
    expect(describeMinute(23 * 60 + 5)).toBe("11:05 pm");
    expect(describeWindows([{ days: [1, 2, 3, 4, 5, 6], startMinute: 420, endMinute: 660 }])).toBe(
      "Mon to Sat, 7:00 am to 11:00 am",
    );
    expect(describeWindows([])).toBe("Always available");
  });
});

describe("daily reset of sold-out switches (Tech_3.2.2)", () => {
  const base = { timezone: "Asia/Kolkata", cutoff: "04:00" };
  const switchedAt = new Date("2026-10-22T14:00:00Z"); // 19:30 IST Thursday
  it("keeps things sold out the same business day", () => {
    const now = new Date("2026-10-22T20:00:00Z"); // 01:30 IST Friday, still Thursday's business day
    expect(stillAvailable(false, switchedAt, { ...base, daily: true, now })).toBe(false);
  });
  it("brings them back after the cut-off", () => {
    const now = new Date("2026-10-22T23:00:00Z"); // 04:30 IST Friday
    expect(stillAvailable(false, switchedAt, { ...base, daily: true, now })).toBe(true);
    expect(stillAvailable(false, switchedAt, { ...base, daily: false, now })).toBe(false);
  });
  it("treats an available flag as available and a missing time as sold out", () => {
    const now = new Date("2026-10-30T00:00:00Z");
    expect(stillAvailable(true, null, { ...base, daily: true, now })).toBe(true);
    expect(stillAvailable(false, null, { ...base, daily: true, now })).toBe(false);
  });
});
