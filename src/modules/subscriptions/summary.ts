import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { organizations } from "@/modules/tenancy/schema";
import { loadOrganizationAccess, coreProduct, type AccessState } from "./access";
import { subscriptions } from "./schema";
import type { SubscriptionStatus } from "./types";

/**
 * The one-row summary of a restaurant's billing (`subscriptions`). Access never reads it: gates work from the entitlement
 * dates (`access.ts`). It exists so the Super Admin overview, lists and counts have a single status per restaurant. It is
 * rewritten whenever entitlements change and by the daily sweep.
 */
const STATE_RANK: Record<AccessState, number> = { active: 3, trial: 2, grace: 1, expired: 0 };

function statusFor(best: AccessState | null): SubscriptionStatus {
  switch (best) {
    case "active":
      return "active";
    case "trial":
      return "trial";
    case "grace":
      return "grace";
    default:
      return "expired";
  }
}

/** Brings the summary row in line with the outlets' core entitlements. Creates it if the restaurant has none yet. */
export async function syncSubscriptionSummary(tx: Tx, organizationId: string, now: Date = new Date()): Promise<void> {
  const { outlets } = await loadOrganizationAccess(tx, organizationId, "*", now);
  const cores = outlets.map((o) => o.core).filter((c): c is NonNullable<typeof c> => c !== null);
  const best = cores.reduce<AccessState | null>(
    (acc, c) => (acc === null || STATE_RANK[c.state] > STATE_RANK[acc] ? c.state : acc),
    null,
  );
  const ends = cores.map((c) => c.endsAt).filter((d): d is Date => d !== null);
  const latestEnd = ends.length ? new Date(Math.max(...ends.map((d) => d.getTime()))) : now;
  const trials = cores.map((c) => c.trialEndsAt).filter((d): d is Date => d !== null);
  const trialEnd = trials.length ? new Date(Math.max(...trials.map((d) => d.getTime()))) : null;
  const [existing] = await tx
    .select({
      id: subscriptions.id,
      status: subscriptions.status,
      suspendedBy: subscriptions.suspendedBy,
    })
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, organizationId))
    .limit(1);
  const [org] = await tx
    .select({ status: organizations.status })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  // A restaurant the platform suspended stays suspended in the summary until the platform lifts it.
  const platformSuspended = org?.status === "suspended" && existing?.suspendedBy === "platform";
  const status: SubscriptionStatus = platformSuspended ? "suspended" : statusFor(best);
  const core = await coreProduct(tx);
  if (!existing) {
    await tx
      .insert(subscriptions)
      .values({
        organizationId,
        planId: core.id,
        status,
        billingCycle: "monthly",
        currentPeriodStart: now,
        currentPeriodEnd: latestEnd,
        trialEndsAt: trialEnd,
      })
      .onConflictDoNothing();
    return;
  }
  const changed = existing.status !== status;
  await tx
    .update(subscriptions)
    .set({
      planId: core.id,
      status,
      currentPeriodEnd: latestEnd,
      trialEndsAt: trialEnd,
      ...(changed ? { statusChangedAt: now } : {}),
      updatedAt: now,
    })
    .where(eq(subscriptions.id, existing.id));
}
