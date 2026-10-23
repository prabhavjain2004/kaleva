import { describe, expect, it } from "vitest";
import { DUNNING, nextDunningState } from "./billing-lifecycle";
import { serviceFinancialYear } from "./invoices";
import { hardLimit, usagePeriod } from "./usage";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-10-22T10:00:00Z");
const sub = (over: Partial<Parameters<typeof nextDunningState>[0]>) => ({
  status: "active",
  trialEndsAt: null,
  currentPeriodEnd: new Date(now.getTime() + 10 * DAY),
  statusChangedAt: now,
  providerSubscriptionId: "sub_1",
  ...over,
});
const ago = (days: number) => new Date(now.getTime() - days * DAY);

describe("dunning schedule (Tech_8.3.3)", () => {
  it("leaves a paid-up subscription alone", () => {
    expect(nextDunningState(sub({}), now)).toBeNull();
  });
  it("moves an unpaid period to past_due only after the slack for the webhook to arrive", () => {
    expect(nextDunningState(sub({ currentPeriodEnd: ago(1) }), now)).toBeNull();
    expect(nextDunningState(sub({ currentPeriodEnd: ago(DUNNING.periodEndSlackDays + 0.1) }), now)).toBe("past_due");
  });
  it("never dunns a plan that has no provider to charge it", () => {
    expect(nextDunningState(sub({ providerSubscriptionId: null, currentPeriodEnd: ago(30) }), now)).toBeNull();
  });
  it("walks past_due, grace, suspended", () => {
    expect(nextDunningState(sub({ status: "past_due", statusChangedAt: ago(1) }), now)).toBeNull();
    expect(nextDunningState(sub({ status: "past_due", statusChangedAt: ago(DUNNING.pastDueDays) }), now)).toBe("grace");
    expect(nextDunningState(sub({ status: "grace", statusChangedAt: ago(DUNNING.graceDays - 1) }), now)).toBeNull();
    expect(nextDunningState(sub({ status: "grace", statusChangedAt: ago(DUNNING.graceDays) }), now)).toBe("suspended");
  });
  it("expires an unpaid trial, then suspends", () => {
    expect(nextDunningState(sub({ status: "trial", trialEndsAt: new Date(now.getTime() + DAY) }), now)).toBeNull();
    expect(nextDunningState(sub({ status: "trial", trialEndsAt: ago(1) }), now)).toBe("expired");
    expect(nextDunningState(sub({ status: "expired", statusChangedAt: ago(DUNNING.expiredDays) }), now)).toBe("suspended");
  });
  it("ends a cancelled plan at the end of the paid period", () => {
    expect(nextDunningState(sub({ status: "cancelled", currentPeriodEnd: new Date(now.getTime() + DAY) }), now)).toBeNull();
    expect(nextDunningState(sub({ status: "cancelled", currentPeriodEnd: ago(1) }), now)).toBe("expired");
  });
  it("does nothing for a suspended subscription", () => {
    expect(nextDunningState(sub({ status: "suspended", statusChangedAt: ago(100) }), now)).toBeNull();
  });
});

describe("limits and periods (Tech_8.5)", () => {
  it("allows ten percent past the plan before the hard limit", () => {
    expect(hardLimit(500)).toBe(550);
    expect(hardLimit(2)).toBe(3);
    expect(hardLimit(1)).toBe(2);
  });
  it("counts months in India", () => {
    expect(usagePeriod(new Date("2026-10-31T19:00:00Z"))).toBe("2026-11");
    expect(usagePeriod(new Date("2026-10-31T17:00:00Z"))).toBe("2026-10");
  });
  it("starts the financial year on 1 April", () => {
    expect(serviceFinancialYear("2027-03-31")).toBe("2026-27");
    expect(serviceFinancialYear("2027-04-01")).toBe("2027-28");
    expect(serviceFinancialYear("2026-12-31")).toBe("2026-27");
  });
});
