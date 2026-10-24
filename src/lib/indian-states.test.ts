import { describe, expect, it } from "vitest";
import { INDIAN_STATES, matchIndianState } from "./indian-states";

describe("Indian states", () => {
  it("lists 28 states and 8 union territories, each once, in order", () => {
    expect(INDIAN_STATES).toHaveLength(36);
    expect(new Set(INDIAN_STATES).size).toBe(36);
    expect([...INDIAN_STATES]).toEqual([...INDIAN_STATES].sort((a, b) => a.localeCompare(b)));
  });
  it("finds the listed spelling whatever the case or spacing", () => {
    expect(matchIndianState("madhya pradesh")).toBe("Madhya Pradesh");
    expect(matchIndianState("  TAMIL   NADU ")).toBe("Tamil Nadu");
    expect(matchIndianState("Jammu & Kashmir")).toBe("Jammu and Kashmir");
  });
  it("returns null for anything that is not an Indian state", () => {
    expect(matchIndianState("California")).toBeNull();
    expect(matchIndianState("")).toBeNull();
    expect(matchIndianState(null)).toBeNull();
    expect(matchIndianState(undefined)).toBeNull();
  });
});
