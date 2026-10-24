import { describe, expect, it } from "vitest";
import { STEPS, describeMinutesLeft, minutesLeft, nextStep, stepDefinition, suggestedCounters, visibleSteps } from "./steps";

describe("onboarding steps (onboarding-ux.md, Tech_2.1.1)", () => {
  it("lists only steps whose screens exist", () => {
    const ids = visibleSteps({ teamSize: null }).map((s) => s.id);
    expect(ids).toEqual(["about", "outlet", "kitchen", "tables", "taxes", "menu", "team"]);
    expect(STEPS.find((s) => s.id === "menu")?.shipped).toBe(true);
    expect(STEPS.find((s) => s.id === "test")?.shipped).toBe(false);
  });

  it("skips the team step for 'just me'", () => {
    expect(visibleSteps({ teamSize: "just_me" }).some((s) => s.id === "team")).toBe(false);
    expect(visibleSteps({ teamSize: "small" }).some((s) => s.id === "team")).toBe(true);
  });

  it("moves to the first step that is neither done nor skipped, and finishes with null", () => {
    const profile = { teamSize: "just_me" };
    expect(nextStep({}, profile)).toBe("about");
    expect(nextStep({ about: "done", outlet: "skipped" }, profile)).toBe("kitchen");
    expect(nextStep({ about: "done", outlet: "done", kitchen: "done", tables: "done", taxes: "done" }, profile)).toBe("menu");
    expect(nextStep({ about: "done", outlet: "done", kitchen: "done", tables: "done", taxes: "done", menu: "done" }, profile)).toBeNull();
  });

  it("counts the minutes still to do", () => {
    const profile = { teamSize: "just_me" };
    const all = minutesLeft({}, profile);
    expect(all).toBeGreaterThan(0);
    expect(minutesLeft({ about: "done" }, profile)).toBe(all - (stepDefinition("about")?.minutes ?? 0));
    expect(describeMinutesLeft(6)).toBe("About 6 minutes left");
    expect(describeMinutesLeft(1)).toBe("About 1 minute left");
    expect(describeMinutesLeft(0)).toBe("All done");
  });

  it("never lets a step needed for go-live be skipped by definition", () => {
    const required = STEPS.filter((s) => s.requiredForGoLive).map((s) => s.id);
    expect(required).toEqual(["about", "tables", "taxes", "menu", "test"]);
  });

  it("suggests counters from the kind of place", () => {
    expect(suggestedCounters("cafe")).toContain("Coffee bar");
    expect(suggestedCounters("bar")).toContain("Bar");
    expect(suggestedCounters(null)[0]).toBe("Kitchen");
  });
});
