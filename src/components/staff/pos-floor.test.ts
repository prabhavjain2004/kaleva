import { describe, expect, it } from "vitest";
import type { TableBoardItemView } from "@/modules/orders/client";
import { groupFloor, tileNote } from "./pos-floor";

function item(over: Partial<TableBoardItemView>): TableBoardItemView {
  return {
    kind: "table",
    guestName: null,
    tableId: "t1",
    tableLabel: "T1",
    seats: 4,
    areaId: null,
    areaName: "Main floor",
    status: "free",
    sessionId: null,
    openOrderCount: 0,
    oldestOrderMinutes: null,
    totalPaise: 0,
    hasCallWaiter: false,
    hasBillRequest: false,
    cleaningMinutes: null,
    ...over,
  };
}

describe("groupFloor", () => {
  it("groups tables by area in board order and keeps tickets apart", () => {
    const floor = groupFloor([
      item({ tableId: "a", tableLabel: "T1", areaName: "Main floor" }),
      item({ tableId: "b", tableLabel: "R1", areaName: "Roof" }),
      item({ tableId: "c", tableLabel: "T2", areaName: "Main floor" }),
      item({ kind: "walk_up", tableId: "w", tableLabel: "Walk-up token 7", guestName: "Asha", sessionId: "s1", status: "ordering" }),
    ]);
    expect(floor.areas.map((a) => [a.name, a.tiles.map((t) => t.tableId)])).toEqual([
      ["Main floor", ["a", "c"]],
      ["Roof", ["b"]],
    ]);
    expect(floor.tickets).toHaveLength(1);
    expect(floor.tickets[0]?.label).toBe("Walk-up token 7 · Asha");
  });
});

describe("tileNote", () => {
  const tile = (over: Partial<TableBoardItemView>) => groupFloor([item(over)]).areas[0]!.tiles[0]!;
  it("says what needs doing before what is on the table", () => {
    expect(tileNote(tile({ status: "bill_requested", sessionId: "s", totalPaise: 50000 }))).toEqual({ text: "Bill asked", tone: "late" });
    expect(tileNote(tile({ sessionId: "s", hasCallWaiter: true }))).toEqual({ text: "Calling", tone: "late" });
  });
  it("shows a free table, a seated table and a running total", () => {
    expect(tileNote(tile({}))).toEqual({ text: "Free", tone: "quiet" });
    expect(tileNote(tile({ sessionId: "s" }))).toEqual({ text: "Seated", tone: "busy" });
    expect(tileNote(tile({ sessionId: "s", totalPaise: 84000 }))?.text).toContain("840");
  });
});

describe("tileNote for a table that needs cleaning (issue #80)", () => {
  it("says so on a free table that was left dirty, and still says Free on a clean one", () => {
    const dirty = groupFloor([item({ status: "needs_cleaning", cleaningMinutes: 6 })]).areas[0]!.tiles[0]!;
    expect(tileNote(dirty)?.text).toBe("Needs cleaning");
    const clean = groupFloor([item({})]).areas[0]!.tiles[0]!;
    expect(tileNote(clean)?.text).toBe("Free");
  });
});
