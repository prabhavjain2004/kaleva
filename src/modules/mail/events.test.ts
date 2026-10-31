import { describe, expect, it } from "vitest";
import type { OutboxEventRow } from "@/lib/outbox";
import { hashEmail, jobFromEvent } from "./service";

function event(over: Partial<OutboxEventRow>): OutboxEventRow {
  return {
    id: "00000000-0000-7000-8000-000000000001",
    organizationId: "00000000-0000-7000-8000-0000000000aa",
    branchId: "00000000-0000-7000-8000-0000000000bb",
    type: "daily_close.closed",
    aggregateType: "daily_close",
    aggregateId: "x",
    payload: {},
    dedupeKey: null,
    attempts: 0,
    nextAttemptAt: new Date(),
    dispatchedAt: null,
    lastError: null,
    createdAt: new Date(),
    ...over,
  } as OutboxEventRow;
}

describe("outbox events become email jobs (Tech_7.6.3)", () => {
  it("ignores events that send no email", () => {
    expect(jobFromEvent(event({ type: "order.created" }))).toBeNull();
    expect(jobFromEvent(event({ type: "ticket.created" }))).toBeNull();
  });
  it("uses the event's own dedupe key, else its id, so a repeat is the same job", () => {
    const a = jobFromEvent(event({ type: "session.stale", dedupeKey: "session.stale:s1" }));
    const b = jobFromEvent(event({ type: "session.stale", dedupeKey: "session.stale:s1", id: "other" }));
    expect(a?.dedupeKey).toBe("mail:session.stale:s1");
    expect(b?.dedupeKey).toBe(a?.dedupeKey);
    expect(jobFromEvent(event({}))?.dedupeKey).toBe("mail:daily_close.closed:00000000-0000-7000-8000-000000000001");
  });
  it("sends restaurant events to the Admins and an export link to the one who asked", () => {
    const close = jobFromEvent(event({ payload: { businessDate: "2026-10-22", totalBilledPaise: 5, variancePaise: -1 } }));
    expect(close).toMatchObject({ template: "day_closed", audience: "org_admins", category: "digest" });
    const exp = jobFromEvent(
      event({ type: "export.ready", payload: { requestedByUserId: "00000000-0000-7000-8000-0000000000cc", exportToken: "t", exportId: "e" } }),
    );
    expect(exp).toMatchObject({ template: "export_ready", audience: "user", category: "critical" });
    expect(jobFromEvent(event({ type: "export.ready", payload: { requestedByUserId: "not-a-uuid" } }))).toBeNull();
  });
  it("marks billing and account events critical", () => {
    for (const type of ["subscription.notice", "tenant.lifecycle", "subscription.invoice_issued"]) {
      expect(jobFromEvent(event({ type, payload: { kind: "grace" } }))?.category, type).toBe("critical");
    }
  });
  it("never puts an address in a job", () => {
    const job = jobFromEvent(event({ type: "subscription.notice", payload: { kind: "grace", email: "x@y.test" } }));
    expect(JSON.stringify(job)).not.toContain("x@y.test");
  });
  it("tells the admins at once when an online payment needs a refund (issue #54)", () => {
    const job = jobFromEvent(
      event({
        type: "online_payment.refund_needed",
        payload: { billId: "b1", amountPaise: 26_250, reason: "An order is waiting." },
      }),
    );
    expect(job).toMatchObject({
      template: "online_refund_needed",
      audience: "org_admins",
      category: "critical",
      payload: { amountPaise: 26_250, reason: "An order is waiting." },
    });
  });
  it("hashes addresses the same however they are typed", () => {
    expect(hashEmail(" A@B.test ")).toBe(hashEmail("a@b.test"));
  });
});
