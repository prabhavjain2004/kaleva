import { describe, expect, it } from "vitest";
import { compareTableLabels, describeTotals, readTableGroups, summarizeGroups } from "./groups";

const row = (count: string, seats: string, area = "") => ({ count, seats, area });

describe("compareTableLabels", () => {
  it("orders by number, so Table 2 comes before Table 10", () => {
    const labels = ["Table 10", "Table 2", "Table 1", "Table 15", "Table 3", "Table 11"];
    expect([...labels].sort(compareTableLabels)).toEqual(["Table 1", "Table 2", "Table 3", "Table 10", "Table 11", "Table 15"]);
  });

  it("keeps names without numbers in a stable order", () => {
    expect(["Patio", "Bar 2", "Bar 10", "Bar 1"].sort(compareTableLabels)).toEqual(["Bar 1", "Bar 2", "Bar 10", "Patio"]);
    expect(compareTableLabels("A", "a")).not.toBe(0);
  });
});

describe("summarizeGroups", () => {
  it("adds up tables and seats and numbers the rows straight through", () => {
    const s = summarizeGroups([row("5", "4"), row("6", "6")]);
    expect(s.tables).toBe(11);
    expect(s.seats).toBe(56);
    expect(s.ranges).toEqual([
      { from: 1, to: 5 },
      { from: 6, to: 11 },
    ]);
  });

  it("leaves an unfinished row out instead of counting it as zero", () => {
    const s = summarizeGroups([row("5", "4"), row("", "6")]);
    expect(s.tables).toBe(5);
    expect(s.seats).toBe(20);
    expect(s.ranges[1]).toBeNull();
  });

  it("describes totals in the singular and the plural", () => {
    expect(describeTotals({ tables: 11, seats: 56 })).toBe("11 tables, 56 seats");
    expect(describeTotals({ tables: 1, seats: 1 })).toBe("1 table, 1 seat");
  });
});

describe("readTableGroups", () => {
  it("reads rows and drops blank ones", () => {
    expect(readTableGroups([row("5", "4", " Indoor "), row("", "", ""), row("6", "6")])).toEqual({
      groups: [
        { count: 5, seats: 4, area: "Indoor" },
        { count: 6, seats: 6, area: "" },
      ],
    });
  });

  it("uses 4 seats when the seats are left blank", () => {
    expect(readTableGroups([row("3", "")])).toEqual({ groups: [{ count: 3, seats: 4, area: "" }] });
  });

  it("names the row that is wrong", () => {
    expect(readTableGroups([row("5", "4"), row("0", "6")])).toEqual({ error: "Enter how many tables in row 2, as a whole number." });
    expect(readTableGroups([row("5", "4"), row("2", "101")])).toEqual({ error: "Seats in row 2 must be a number from 1 to 100." });
    expect(readTableGroups([row("2.5", "4")])).toEqual({ error: "Enter how many tables, as a whole number." });
  });

  it("asks for at least one row and caps the total", () => {
    expect(readTableGroups([row("", "")])).toEqual({ error: "Enter how many tables you have." });
    expect(readTableGroups([row("150", "4"), row("60", "4")])).toEqual({ error: "You can add up to 200 tables at a time. You entered 210." });
  });
});
