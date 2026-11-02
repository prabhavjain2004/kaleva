import { describe, expect, it } from "vitest";
import { ESCALATE_AFTER_MINUTES, requestEmphasis, sortByEmphasis } from "./service-request-routing";

const WAITER = "waiter-ravi";
const OTHER = "waiter-meera";
const asked = new Date("2026-11-02T12:00:00.000Z");
const at = (minutes: number) => new Date(asked.getTime() + minutes * 60_000);
const base = { createdAt: asked, status: "open" as const };

describe("who a service request is shown to first (issue #75)", () => {
  it("behaves as before for a table with no waiter", () => {
    expect(requestEmphasis({ ...base, assignedUserId: null, viewerUserId: WAITER, now: at(0) })).toBe("normal");
    expect(requestEmphasis({ ...base, assignedUserId: null, viewerUserId: WAITER, now: at(30) })).toBe("normal");
  });

  it("highlights the request for the assigned waiter, however long it has waited", () => {
    for (const minutes of [0, 1, 5, 60]) {
      expect(requestEmphasis({ ...base, assignedUserId: WAITER, viewerUserId: WAITER, now: at(minutes) })).toBe("yours");
    }
  });

  it("dims it for everyone else for the first two minutes", () => {
    expect(requestEmphasis({ ...base, assignedUserId: WAITER, viewerUserId: OTHER, now: at(0) })).toBe("dimmed");
    expect(
      requestEmphasis({ ...base, assignedUserId: WAITER, viewerUserId: OTHER, now: at(ESCALATE_AFTER_MINUTES - 0.01) }),
    ).toBe("dimmed");
  });

  it("highlights it for everyone after two minutes unacknowledged", () => {
    expect(
      requestEmphasis({ ...base, assignedUserId: WAITER, viewerUserId: OTHER, now: at(ESCALATE_AFTER_MINUTES) }),
    ).toBe("everyone");
    expect(requestEmphasis({ ...base, assignedUserId: WAITER, viewerUserId: OTHER, now: at(10) })).toBe("everyone");
  });

  it("stops asking for attention once someone is on the way", () => {
    const acked = { ...base, status: "acknowledged" as const, assignedUserId: WAITER, now: at(10) };
    expect(requestEmphasis({ ...acked, viewerUserId: OTHER })).toBe("normal");
    expect(requestEmphasis({ ...acked, viewerUserId: WAITER })).toBe("yours");
  });

  it("puts yours first, then the escalated, then the rest, then the dimmed", () => {
    const list = [
      { id: "d", emphasis: "dimmed" as const, createdAt: "2026-11-02T12:00:00.000Z" },
      { id: "n", emphasis: "normal" as const, createdAt: "2026-11-02T12:00:30.000Z" },
      { id: "e", emphasis: "everyone" as const, createdAt: "2026-11-02T12:01:00.000Z" },
      { id: "y2", emphasis: "yours" as const, createdAt: "2026-11-02T12:02:00.000Z" },
      { id: "y1", emphasis: "yours" as const, createdAt: "2026-11-02T12:01:30.000Z" },
    ];
    expect(sortByEmphasis(list).map((r) => r.id)).toEqual(["y1", "y2", "e", "n", "d"]);
  });
});
