import { describe, expect, it, vi } from "vitest";

vi.mock("../env", () => ({ serverEnv: () => ({ APP_URL: "https://app.example.test/" }) }));

const {
  dailyCloseMessage,
  exportReadyMessage,
  invitationMessage,
  resetPasswordMessage,
  staleSessionMessage,
  subscriptionNoticeMessage,
  tenantLifecycleMessage,
  verifyEmailMessage,
} = await import("./templates");

describe("email templates (Tech_7.6.2, UX_7.6.1)", () => {
  it("keeps the wording of the sign-in emails and puts the link first in the plain text", async () => {
    const m = await verifyEmailMessage({ to: "a@b.test", name: "Asha", url: "https://x.test/verify?t=1" });
    expect(m.subject).toBe("Confirm your email for Kaleva");
    expect(m.text).toContain("Hi Asha, open the link to finish creating your account. It works once and expires in 24 hours.");
    expect(/https?:\/\/\S+/.exec(m.text)?.[0]).toBe("https://x.test/verify?t=1");
    expect(m.html).toContain("Confirm email");
    const r = await resetPasswordMessage({ to: "a@b.test", name: "Asha", url: "https://x.test/r" });
    expect(r.text).toContain("expires in 1 hour");
  });

  it("never lets user text become markup", async () => {
    const m = await invitationMessage({
      to: "a@b.test",
      restaurant: "<script>alert(1)</script>",
      inviter: "Ravi",
      accessLevel: "Waiter",
      url: "https://x.test/accept",
      expiresInDays: 3,
    });
    expect(m.html).not.toContain("<script>alert(1)</script>");
    expect(m.html).toContain("&lt;script&gt;");
  });

  it("puts an unsubscribe link on digests and not on critical mail", async () => {
    const digest = await dailyCloseMessage({
      to: "a@b.test",
      restaurant: "Spice Route",
      outlet: "Main",
      businessDate: "2026-10-22",
      netSalesPaise: 125_000,
      billedPaise: 131_250,
      cashVariancePaise: -500,
      openTables: 1,
      unsubscribeUrl: "https://x.test/unsubscribe/abc",
    });
    expect(digest.text).toContain("https://x.test/unsubscribe/abc");
    expect(digest.text).toContain("Net sales: ₹1,250.00");
    expect(digest.subject).toContain("Spice Route");

    const stale = await staleSessionMessage({
      to: "a@b.test",
      restaurant: "Spice Route",
      outlet: "Main",
      table: "Table 4",
      openForHours: 5,
      unsubscribeUrl: "https://x.test/unsubscribe/abc",
    });
    expect(stale.text).toContain("unsubscribe");

    for (const kind of ["payment_failed", "trial_ended", "grace", "suspended", "reactivated", "payment_received"] as const) {
      const m = await subscriptionNoticeMessage({ to: "a@b.test", restaurant: "Spice Route", kind, deadline: "30 Oct 2026" });
      expect(m.text, kind).not.toContain("unsubscribe");
      expect(m.subject, kind).toContain("Spice Route");
    }
    for (const kind of ["suspended_by_platform", "reactivated_by_platform", "deletion_requested", "deletion_cancelled"] as const) {
      const m = await tenantLifecycleMessage({ to: "a@b.test", restaurant: "Spice Route", kind, date: "30 Nov 2026" });
      expect(m.text, kind).not.toContain("unsubscribe");
    }
  });

  it("builds the export link from the app address without a double slash", async () => {
    const m = await exportReadyMessage({
      to: "a@b.test",
      restaurant: "Spice Route",
      what: "Your sales report",
      url: "https://app.example.test/api/exports/tok",
      expiresAt: "23 Oct 2026",
    });
    expect(m.text).toContain("https://app.example.test/api/exports/tok");
    expect(m.text).toContain("23 Oct 2026");
    const open = await dailyCloseMessage({
      to: "a@b.test",
      restaurant: "R",
      outlet: "O",
      businessDate: "2026-10-22",
      netSalesPaise: 0,
      billedPaise: 0,
      cashVariancePaise: 0,
      openTables: 0,
      unsubscribeUrl: "u",
    });
    expect(open.text).toContain("https://app.example.test/app/reports");
  });
});
