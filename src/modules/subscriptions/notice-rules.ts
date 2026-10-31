import type { BranchAccess, ProductAccess } from "./access";
import type { BillingConfig } from "./config";

/**
 * Pure rules for renewal notices and AutoPay limits (PRD sections 5 and 7), kept apart from the database code so they can be
 * tested on their own.
 */

/** Which notices are due for a restaurant right now. Pure, so it can be tested. */
export function dueNotices(
  outlets: BranchAccess[],
  config: Pick<BillingConfig, "reminderDays" | "finalWarningHours">,
  now: Date,
): { kind: string; key: string; deadline: Date | null }[] {
  const out: { kind: string; key: string; deadline: Date | null }[] = [];
  const DAY = 24 * 60 * 60 * 1000;
  const live = outlets.map((o) => o.core).filter((c): c is ProductAccess => c !== null && (c.state === "active" || c.state === "trial") && c.endsAt !== null);
  if (live.length) {
    const next = live.reduce((a, c) => (c.endsAt! < a.endsAt! ? c : a));
    const crossed = config.reminderDays
      .filter((d) => now.getTime() >= next.endsAt!.getTime() - d * DAY)
      .sort((a, b) => a - b)[0];
    if (crossed !== undefined) {
      out.push({ kind: "renewal_reminder", key: `reminder:${crossed}:${next.endsAt!.toISOString()}`, deadline: next.endsAt });
    }
  }
  const inGrace = outlets.map((o) => o.core).filter((c): c is ProductAccess => c !== null && c.state === "grace" && c.graceEndsAt !== null);
  if (inGrace.length) {
    const first = inGrace.reduce((a, c) => (c.graceEndsAt! < a.graceEndsAt! ? c : a));
    out.push({ kind: "payment_overdue", key: `overdue:${first.endsAt!.toISOString()}`, deadline: first.graceEndsAt });
    if (now.getTime() >= first.graceEndsAt!.getTime() - config.finalWarningHours * 60 * 60 * 1000) {
      out.push({ kind: "final_warning", key: `final:${first.endsAt!.toISOString()}`, deadline: first.graceEndsAt });
    }
  }
  const restricted = outlets
    .map((o) => o.core)
    .filter((c): c is ProductAccess => c !== null && c.state === "expired" && c.endsAt !== null && c.graceEndsAt !== null);
  if (restricted.length) {
    const first = restricted.reduce((a, c) => (c.endsAt! < a.endsAt! ? c : a));
    out.push({ kind: "access_restricted", key: `restricted:${first.endsAt!.toISOString()}`, deadline: null });
  }
  return out;
}

/** The most one AutoPay collection may take: twice the cost of renewing everything for 30 days now, never below a floor. */
export function mandateCap(monthlyTotalPaise: number): number {
  return Math.max(monthlyTotalPaise * 2, 100_000);
}
