import { describe, expect, it } from "vitest";
import { ALLOWED_TICKET_TRANSITIONS } from "./tickets";
import { ALLOWED_TRANSITIONS } from "./transition";
import {
  CANNOT_MAKE_REASONS,
  DELAY_REASONS,
  RECALL_REASONS,
  isCannotMakeReason,
  isDelayReason,
  isRecallReason,
} from "./kitchen-reasons";

describe("kitchen reasons (issue #79)", () => {
  it("accept every reason on their own list and nothing else", () => {
    for (const r of RECALL_REASONS) expect(isRecallReason(r)).toBe(true);
    for (const r of DELAY_REASONS) expect(isDelayReason(r)).toBe(true);
    for (const r of CANNOT_MAKE_REASONS) expect(isCannotMakeReason(r)).toBe(true);
    expect(isRecallReason("Waiting for ingredients")).toBe(false);
    expect(isDelayReason("Marked ready by mistake")).toBe(false);
    expect(isCannotMakeReason("")).toBe(false);
    expect(isRecallReason("marked ready by mistake")).toBe(false);
  });
});

describe("ticket and order transitions with a recall (issue #79)", () => {
  it("lets a ready ticket go back to preparing, and still be cancelled", () => {
    expect(ALLOWED_TICKET_TRANSITIONS.ready).toEqual(expect.arrayContaining(["preparing", "cancelled"]));
  });

  it("still has no move out of cancelled, and no move back to queued or accepted", () => {
    expect(ALLOWED_TICKET_TRANSITIONS.cancelled).toEqual([]);
    expect(ALLOWED_TICKET_TRANSITIONS.ready).not.toContain("queued");
    expect(ALLOWED_TICKET_TRANSITIONS.ready).not.toContain("accepted");
    expect(ALLOWED_TICKET_TRANSITIONS.preparing).not.toContain("queued");
  });

  it("lets a ready order go back to in_preparation, but never a served or settled one", () => {
    expect(ALLOWED_TRANSITIONS.ready).toContain("in_preparation");
    expect(ALLOWED_TRANSITIONS.served).toEqual(["settled"]);
    expect(ALLOWED_TRANSITIONS.settled).toEqual([]);
    expect(ALLOWED_TRANSITIONS.in_preparation).not.toContain("confirmed");
  });
});
