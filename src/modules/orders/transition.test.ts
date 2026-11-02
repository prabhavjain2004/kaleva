import { describe, expect, it } from "vitest";
import { ALLOWED_TRANSITIONS } from "./transition";
import { ALLOWED_TICKET_TRANSITIONS } from "./tickets";
import { CANCELLATION_REASONS } from "./cancellation";
import { ORDER_STATUSES, TICKET_STATUSES, type OrderStatus } from "./schema";

describe("Phase 5 Order State Machine (Tech_5.1.1, HLD_5.1.1)", () => {
  it("defines all expected order statuses", () => {
    expect(ORDER_STATUSES).toEqual([
      "pending_confirmation",
      "confirmed",
      "in_preparation",
      "ready",
      "served",
      "settled",
      "rejected",
      "cancelled",
    ]);
  });

  it("allows only legal transitions from pending_confirmation", () => {
    expect(ALLOWED_TRANSITIONS.pending_confirmation).toEqual([
      "confirmed",
      "rejected",
      "cancelled",
    ]);
  });

  it("allows confirmed to transition to in_preparation, ready, rejected (declined before the kitchen starts), or cancelled", () => {
    expect(ALLOWED_TRANSITIONS.confirmed).toEqual([
      "in_preparation",
      "ready",
      "rejected",
      "cancelled",
    ]);
  });

  it("allows in_preparation to transition to ready or cancelled", () => {
    expect(ALLOWED_TRANSITIONS.in_preparation).toEqual([
      "ready",
      "cancelled",
    ]);
  });

  it("allows ready to transition to served or cancelled, or back to in_preparation when the kitchen recalls a ticket (issue #79)", () => {
    expect(ALLOWED_TRANSITIONS.ready).toEqual(["served", "cancelled", "in_preparation"]);
  });

  it("allows served to transition to settled", () => {
    expect(ALLOWED_TRANSITIONS.served).toEqual(["settled"]);
  });

  it("leaves settled, rejected, and cancelled as terminal states", () => {
    expect(ALLOWED_TRANSITIONS.settled).toEqual([]);
    expect(ALLOWED_TRANSITIONS.rejected).toEqual([]);
    expect(ALLOWED_TRANSITIONS.cancelled).toEqual([]);
  });

  it("never allows jumping directly from pending_confirmation to ready or served", () => {
    expect(ALLOWED_TRANSITIONS.pending_confirmation.includes("ready" as OrderStatus)).toBe(false);
    expect(ALLOWED_TRANSITIONS.pending_confirmation.includes("served" as OrderStatus)).toBe(false);
  });
});

describe("Phase 5 Preparation Ticket State Machine (Tech_5.3.3)", () => {
  it("defines all expected ticket statuses", () => {
    expect(TICKET_STATUSES).toEqual([
      "queued",
      "accepted",
      "preparing",
      "ready",
      "cancelled",
    ]);
  });

  it("allows queued to move to accepted, preparing, ready, or cancelled", () => {
    expect(ALLOWED_TICKET_TRANSITIONS.queued).toEqual([
      "accepted",
      "preparing",
      "ready",
      "cancelled",
    ]);
  });

  it("allows preparing to move to ready or cancelled", () => {
    expect(ALLOWED_TICKET_TRANSITIONS.preparing).toEqual(["ready", "cancelled"]);
  });

  it("leaves cancelled as terminal", () => {
    expect(ALLOWED_TICKET_TRANSITIONS.cancelled).toEqual([]);
  });
});

describe("Cancellation Reasons (Tech_5.7.3)", () => {
  it("provides standard pre-configured reasons", () => {
    expect(CANCELLATION_REASONS).toContain("Item unavailable");
    expect(CANCELLATION_REASONS).toContain("Kitchen closed");
    expect(CANCELLATION_REASONS).toContain("Table problem");
    expect(CANCELLATION_REASONS).toContain("Guest changed mind");
  });
});
