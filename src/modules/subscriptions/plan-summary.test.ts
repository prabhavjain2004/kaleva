import { describe, expect, it } from "vitest";
import { summarisePlan } from "./plan-summary";

const now = new Date("2026-11-05T10:00:00Z");
const day = 86_400_000;
const at = (days: number) => new Date(now.getTime() + days * day);
const config = { trialDays: 14, graceHours: 24, reminderDays: [7, 3] };
const format = (d: Date) => d.toISOString().slice(0, 10);

describe("summarisePlan", () => {
  it("says how many days are left of a free trial and that nothing is charged", () => {
    const s = summarisePlan({ cores: [{ state: "trial", endsAt: at(10), graceEndsAt: null }], config, now, format });
    expect(s.state).toBe("trial");
    expect(s.title).toBe("10 days left in your free trial");
    expect(s.detail).toContain("Nothing is charged");
    expect(s.tone).toBe("info");
    expect(s.daysLeft).toBe(10);
    expect(s.trialProgress).toBeCloseTo(4 / 14, 2);
    expect(s.next).toHaveLength(3);
    expect(s.next[1]?.body).toContain("1 day to pay");
  });

  it("turns the trial into a warning in the last three days", () => {
    const s = summarisePlan({ cores: [{ state: "trial", endsAt: at(2), graceEndsAt: null }], config, now, format });
    expect(s.tone).toBe("warning");
    expect(s.title).toBe("2 days left in your free trial");
  });

  it("uses singular words for the last day", () => {
    const s = summarisePlan({ cores: [{ state: "trial", endsAt: at(1), graceEndsAt: null }], config, now, format });
    expect(s.title).toBe("1 day left in your free trial");
  });

  it("shows a paid plan as active with the paid-until date", () => {
    const s = summarisePlan({ cores: [{ state: "active", endsAt: at(20), graceEndsAt: null }], config, now, format });
    expect(s.state).toBe("active");
    expect(s.title).toBe("Your plan is active");
    expect(s.detail).toBe("Paid until 2026-11-25. 20 days left.");
    expect(s.tone).toBe("success");
    expect(s.cta).toBe("Renew");
  });

  it("warns when a paid plan is about to end", () => {
    const s = summarisePlan({ cores: [{ state: "active", endsAt: at(5), graceEndsAt: null }], config, now, format });
    expect(s.title).toBe("Your plan ends in 5 days");
    expect(s.tone).toBe("warning");
  });

  it("states the real payment deadline in the payment window", () => {
    const s = summarisePlan({
      cores: [{ state: "grace", endsAt: at(-1), graceEndsAt: at(0.5) }],
      config,
      now,
      format,
    });
    expect(s.state).toBe("grace");
    expect(s.deadline).toEqual(at(0.5));
    expect(s.detail).toContain(`Pay by ${format(at(0.5))}`);
    expect(s.detail).toContain("orders and the kitchen carry on");
    expect(s.tone).toBe("warning");
  });

  it("puts the worst outlet first: an expired outlet beats a trial one", () => {
    const s = summarisePlan({
      cores: [
        { state: "trial", endsAt: at(9), graceEndsAt: null },
        { state: "expired", endsAt: at(-3), graceEndsAt: at(-2) },
      ],
      config,
      now,
      format,
    });
    expect(s.state).toBe("expired");
    expect(s.title).toBe("New orders are paused");
    expect(s.tone).toBe("danger");
  });

  it("uses the outlet that ends soonest when several are running", () => {
    const s = summarisePlan({
      cores: [
        { state: "active", endsAt: at(30), graceEndsAt: null },
        { state: "trial", endsAt: at(4), graceEndsAt: null },
      ],
      config,
      now,
      format,
    });
    expect(s.state).toBe("trial");
    expect(s.daysLeft).toBe(4);
  });

  it("asks to choose a plan when nothing was ever switched on", () => {
    const s = summarisePlan({ cores: [], config, now, format });
    expect(s.state).toBe("none");
    expect(s.cta).toBe("Choose a plan");
    expect(s.endsAt).toBeNull();
  });
});

describe("summarisePlan with autopay on", () => {
  const auto = { nextChargeAt: at(12) };

  it("says the next charge and that nothing needs doing, instead of asking to renew", () => {
    const s = summarisePlan({ cores: [{ state: "active", endsAt: at(12), graceEndsAt: null }], config, now, format, autopay: auto });
    expect(s.detail).toContain("Autopay is on");
    expect(s.next[0]).toMatchObject({ title: format(at(12)) });
    expect(s.next[0]?.body).toContain("Autopay charges you for the next 30 days");
    expect(s.next.map((n) => n.title)).toContain("Stop any time");
    expect(s.cta).toBe("Pay for extra days");
  });

  it("keeps the first trial step, then the charge", () => {
    const s = summarisePlan({ cores: [{ state: "trial", endsAt: at(10), graceEndsAt: null }], config, now, format, autopay: auto });
    expect(s.next[0]?.title).toBe("Now");
    expect(s.next).toHaveLength(3);
  });

  it("does not hide a plan that is already late or paused", () => {
    const grace = summarisePlan({ cores: [{ state: "grace", endsAt: at(-1), graceEndsAt: at(0.5) }], config, now, format, autopay: auto });
    expect(grace.state).toBe("grace");
    expect(grace.detail).not.toContain("Autopay is on");
    const expired = summarisePlan({ cores: [{ state: "expired", endsAt: at(-3), graceEndsAt: at(-2) }], config, now, format, autopay: auto });
    expect(expired.state).toBe("expired");
  });

  it("changes nothing when autopay is off", () => {
    const off = summarisePlan({ cores: [{ state: "active", endsAt: at(12), graceEndsAt: null }], config, now, format, autopay: null });
    const none = summarisePlan({ cores: [{ state: "active", endsAt: at(12), graceEndsAt: null }], config, now, format });
    expect(off).toEqual(none);
  });
});
