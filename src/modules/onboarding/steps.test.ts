import { describe, expect, it } from "vitest";
import {
  SERVICE_STYLES,
  STEPS,
  describeMinutesLeft,
  minutesLeft,
  nextStep,
  stepDefinition,
  defaultServiceStyle,
  suggestedCounters,
  visibleSteps,
  wantsCounter,
  wantsTables,
} from "./steps";

describe("onboarding steps (onboarding-ux.md, Tech_2.1.1)", () => {
  it("lists only steps whose screens exist", () => {
    const ids = visibleSteps({ teamSize: null }).map((s) => s.id);
    expect(ids).toEqual(["about", "outlet", "kitchen", "tables", "taxes", "menu", "team"]);
    expect(STEPS.find((s) => s.id === "menu")?.shipped).toBe(true);
    expect(STEPS.every((s) => s.shipped)).toBe(true);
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
    expect(required).toEqual(["about", "tables", "taxes", "menu"]);
  });

  it("words the tables step for the way guests order (counter-service.md D1)", () => {
    const title = (serviceStyle: string | null) => visibleSteps({ teamSize: "small", serviceStyle }).find((s) => s.id === "tables")?.title;
    expect(title(null)).toBe("Tables");
    expect(title("table")).toBe("Tables");
    expect(title("counter")).toBe("Counter QR code");
    expect(title("both")).toBe("Tables and counter QR code");
    // The step stays required and in the same place whichever way they answer.
    for (const style of ["table", "counter", "both"]) {
      const ids = visibleSteps({ teamSize: "small", serviceStyle: style }).map((s) => s.id);
      expect(ids).toEqual(["about", "outlet", "kitchen", "tables", "taxes", "menu", "team"]);
    }
    expect(visibleSteps({ teamSize: "small", serviceStyle: "counter" }).find((s) => s.id === "tables")?.requiredForGoLive).toBe(true);
  });

  it("knows which codes each answer wants", () => {
    expect([wantsTables(null), wantsCounter(null)]).toEqual([true, false]);
    expect([wantsTables("table"), wantsCounter("table")]).toEqual([true, false]);
    expect([wantsTables("counter"), wantsCounter("counter")]).toEqual([false, true]);
    expect([wantsTables("both"), wantsCounter("both")]).toEqual([true, true]);
    expect(SERVICE_STYLES.map((s) => s.value)).toEqual(["table", "counter", "both"]);
  });

  it("starts the service question from the kind of place, and falls back to tables", () => {
    expect(defaultServiceStyle("quick_service")).toBe("counter");
    expect(defaultServiceStyle("cafe")).toBe("both");
    expect(defaultServiceStyle("restaurant")).toBe("table");
    expect(defaultServiceStyle("bar")).toBe("table");
    expect(defaultServiceStyle("other")).toBe("table");
    expect(defaultServiceStyle(null)).toBe("table");
    for (const v of ["quick_service", "cafe", "restaurant", "bar", "other", null]) {
      expect(SERVICE_STYLES.map((s) => s.value)).toContain(defaultServiceStyle(v));
    }
  });

  it("suggests counters from the kind of place", () => {
    expect(suggestedCounters("cafe")).toContain("Coffee bar");
    expect(suggestedCounters("bar")).toContain("Bar");
    expect(suggestedCounters(null)[0]).toBe("Kitchen");
  });
});
