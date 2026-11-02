import { describe, expect, it } from "vitest";
import { TABLE_CLOSE_REASONS, isTableCloseReason, splitCloseNote } from "./close-reasons";

describe("table close reasons (issue #74)", () => {
  it("accepts every reason on the list", () => {
    for (const reason of TABLE_CLOSE_REASONS) expect(isTableCloseReason(reason)).toBe(true);
  });

  it("rejects anything else, including an empty reason and a different case", () => {
    for (const bad of ["", "walked out", "guest left without paying", "Other ", "Made up"]) {
      expect(isTableCloseReason(bad)).toBe(false);
    }
  });

  it("splits a stored close back into reason and note", () => {
    expect(splitCloseNote("Staff meal")).toEqual({ reason: "Staff meal", note: null });
    expect(splitCloseNote("Order mistake: wrong table: keyed twice")).toEqual({
      reason: "Order mistake",
      note: "wrong table: keyed twice",
    });
  });

  it("returns a reason from before the list existed whole", () => {
    expect(splitCloseNote("Walked out: left at 9")).toEqual({ reason: "Walked out: left at 9", note: null });
    expect(splitCloseNote(null)).toEqual({ reason: "", note: null });
  });
});
