import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { forSystem, withScope } from "@/lib/db/scope";
import {
  MemoryEmailProvider,
  setEmailProvider,
  type EmailProvider,
} from "@/lib/email";
import { clearOutboxConsumers, emitEvent } from "@/lib/outbox";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import {
  MAX_EMAIL_ATTEMPTS,
  emailJobs,
  hashEmail,
  issueUnsubscribeToken,
  processEmailJobs,
  registerMailConsumers,
  unsubscribeByToken,
} from "@/modules/mail";
import { createMembership } from "@/modules/tenancy";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Task 7.6: email is sent once even if triggered twice, with retries, only from outbox events,
 * and digest mail has an unsubscribe link while critical mail does not (Tech_7.6.1 to Tech_7.6.3).
 */
const harness = withTestDatabase();
let A: Tenant;
let eventCounter = 0;

beforeAll(async () => {
  harness.db();
  clearOutboxConsumers();
  registerMailConsumers();
  A = await makeTenant("mail");
}, 120_000);

function emit(type: string, payload: Record<string, unknown>, dedupeKey?: string, branch = true) {
  eventCounter += 1;
  return withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
    emitEvent(tx, {
      organizationId: A.orgId,
      branchId: branch ? A.branchId : null,
      type,
      aggregateType: "test",
      aggregateId: `test-${eventCounter}`,
      payload,
      dedupeKey,
    }),
  );
}

async function pump(): Promise<{ sent: number }> {
  await dispatchPendingOutboxEvents(100);
  const r = await processEmailJobs({ limit: 50 });
  return { sent: r.sent };
}

const closedPayload = {
  businessDate: "2026-10-22",
  netSalesPaise: 125_000,
  totalBilledPaise: 131_250,
  variancePaise: -500,
  openSessionsCount: 1,
};

describe("Phase 7.6 — email jobs", () => {
  it("turns an outbox event into one email to the Admins, with an unsubscribe link", async () => {
    harness.mail.sent.length = 0;
    await emit("daily_close.closed", closedPayload, "dc-1");
    const { sent } = await pump();
    expect(sent).toBe(1);
    const mail = harness.mail.sent.find((m) => m.tag === "day-closed");
    expect(mail).toBeDefined();
    expect(mail!.to).toBe(A.owner.email);
    expect(mail!.subject).toContain("Restaurant mail");
    expect(mail!.subject).toContain("2026-10-22");
    expect(mail!.text).toContain("Net sales: ₹1,250.00");
    expect(mail!.text).toContain("/unsubscribe/");
    expect(mail!.html).toContain("Stop emails like this");
  });

  it("sends once even when the same event is triggered twice", async () => {
    harness.mail.sent.length = 0;
    await emit("daily_close.closed", closedPayload, "dc-twice");
    await emit("daily_close.closed", closedPayload, "dc-twice");
    await pump();
    await pump();
    expect(harness.mail.sent.filter((m) => m.tag === "day-closed")).toHaveLength(1);
    const jobs = await forSystem((tx) => tx.select().from(emailJobs).where(eq(emailJobs.dedupeKey, "mail:dc-twice")));
    expect(jobs).toHaveLength(1);
  });

  it("does not put an unsubscribe link on critical mail", async () => {
    harness.mail.sent.length = 0;
    await emit("subscription.notice", { kind: "payment_failed", deadline: "30 Oct 2026" }, "sn-1", false);
    await pump();
    const mail = harness.mail.sent.find((m) => m.tag === "subscription-payment-failed");
    expect(mail).toBeDefined();
    expect(mail!.text).not.toContain("unsubscribe");
    expect(mail!.html).not.toContain("Stop emails like this");
    expect(mail!.text).toContain("30 Oct 2026");
  });

  it("honours an unsubscribe for digests but still sends critical mail", async () => {
    const token = issueUnsubscribeToken(A.orgId, A.owner.email);
    await unsubscribeByToken(token);
    await unsubscribeByToken(token); // asking twice is fine
    harness.mail.sent.length = 0;
    await emit("daily_close.closed", closedPayload, "dc-after-unsub");
    await emit("subscription.notice", { kind: "grace" }, "sn-after-unsub", false);
    await pump();
    expect(harness.mail.sent.filter((m) => m.tag === "day-closed")).toHaveLength(0);
    expect(harness.mail.sent.filter((m) => m.tag === "subscription-grace")).toHaveLength(1);
    await expect(unsubscribeByToken("not-a-token")).rejects.toMatchObject({ code: "not_found" });
  });

  it("retries a partial failure without mailing the same person twice", async () => {
    // A second Admin, so a partial failure can happen: the first mail goes, the second fails once.
    const other = await makeUser("mail-second-admin");
    await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
      createMembership(tx, { userId: other.id, organizationId: A.orgId, kind: "admin" }),
    );
    let failOnce = true;
    const received = new Map<string, number>();
    const flaky: EmailProvider = {
      name: "flaky",
      async send(message) {
        if (message.to === other.email && failOnce) {
          failOnce = false;
          throw new Error("provider hiccup");
        }
        received.set(message.to, (received.get(message.to) ?? 0) + 1);
        return { id: "x" };
      },
    };
    setEmailProvider(flaky);
    try {
      await emit("subscription.notice", { kind: "suspended" }, "sn-retry", false);
      await dispatchPendingOutboxEvents(100);
      const first = await processEmailJobs({ limit: 50 });
      expect(first.retry).toBe(1);
      expect(received.get(A.owner.email)).toBe(1);
      expect(received.get(other.email)).toBeUndefined();

      await harness
        .db()
        .owner.db.update(emailJobs)
        .set({ nextAttemptAt: new Date(Date.now() - 1000) })
        .where(eq(emailJobs.dedupeKey, "mail:sn-retry"));
      const second = await processEmailJobs({ limit: 50 });
      expect(second.sent).toBe(1);
      // The owner was not mailed a second time; the other Admin got it on the retry.
      expect(received.get(A.owner.email)).toBe(1);
      expect(received.get(other.email)).toBe(1);
    } finally {
      setEmailProvider(harness.mail);
    }
  });

  it("backs off after a failure, retries later, and gives up after the last attempt", async () => {
    const down: EmailProvider = {
      name: "down",
      async send() {
        throw new Error("provider down");
      },
    };
    setEmailProvider(down);
    try {
      await emit("subscription.notice", { kind: "trial_ended" }, "sn-down", false);
      await dispatchPendingOutboxEvents(100);
      const r1 = await processEmailJobs({ limit: 50 });
      expect(r1.retry).toBeGreaterThanOrEqual(1);
      const [job] = await forSystem((tx) => tx.select().from(emailJobs).where(eq(emailJobs.dedupeKey, "mail:sn-down")));
      expect(job!.status).toBe("queued");
      expect(job!.attempts).toBe(1);
      expect(job!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
      expect(job!.lastError).toContain("provider down");

      // Not due yet: nothing is claimed.
      expect((await processEmailJobs({ limit: 50 })).claimed).toBe(0);

      // Force every remaining attempt due, until it gives up.
      for (let i = 0; i < MAX_EMAIL_ATTEMPTS; i += 1) {
        await harness.db().owner.db.update(emailJobs).set({ nextAttemptAt: new Date(Date.now() - 1000) }).where(eq(emailJobs.id, job!.id));
        await processEmailJobs({ limit: 50 });
      }
      const [after] = await forSystem((tx) => tx.select().from(emailJobs).where(eq(emailJobs.id, job!.id)));
      expect(after!.status).toBe("failed");
      expect(after!.attempts).toBe(MAX_EMAIL_ATTEMPTS);
    } finally {
      setEmailProvider(harness.mail);
    }

    // A later try with a working provider sends the next event normally.
    harness.mail.sent.length = 0;
    await emit("subscription.notice", { kind: "reactivated" }, "sn-ok", false);
    await pump();
    // One mail per active Admin (the owner and the second Admin added above), each exactly once.
    const reactivated = harness.mail.sent.filter((m) => m.tag === "subscription-reactivated");
    expect(reactivated).toHaveLength(2);
    expect(new Set(reactivated.map((m) => m.to)).size).toBe(2);
  });

  it("only mails active Admins of the restaurant", async () => {
    const T = await makeTenant("mail-b");
    // The owner is the only Admin; the Cashier is staff and must not get restaurant-level mail.
    await withScope({ orgId: T.orgId, branchIds: "*" }, (tx) =>
      emitEvent(tx, {
        organizationId: T.orgId,
        type: "tenant.lifecycle",
        aggregateType: "organization",
        aggregateId: T.orgId,
        payload: { kind: "reactivated_by_platform" },
        dedupeKey: "tl-only-admins",
      }),
    );
    harness.mail.sent.length = 0;
    await pump();
    const mails = harness.mail.sent.filter((m) => m.tag === "tenant-reactivated");
    expect(mails.map((m) => m.to)).toEqual([T.owner.email]);
    expect(mails.some((m) => m.to === T.cashier.email)).toBe(false);

  });

  it("keeps the memory provider type honest", () => {
    expect(harness.mail).toBeInstanceOf(MemoryEmailProvider);
    expect(hashEmail(" Owner@Example.test ")).toBe(hashEmail("owner@example.test"));
  });
});
