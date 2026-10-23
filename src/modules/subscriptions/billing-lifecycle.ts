import { and, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forSystem, withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { emitEvent } from "@/lib/outbox";
import { formatInZone } from "@/lib/time";
import { audit } from "@/modules/audit";
import { organizations } from "@/modules/tenancy/schema";
import {
  getBillingProvider,
  markWebhookProcessed,
  recordWebhookEvent,
  type NormalisedBillingEvent,
} from "./billing-provider";
import { issueServiceInvoice } from "./invoices";
import { planPrices, plans, subscriptions } from "./schema";
import type { SubscriptionStatus } from "./types";
import { serverEnv } from "@/lib/env";

/**
 * Subscription billing: webhooks and dunning (Tech_8.3.2, Tech_8.3.3).
 *
 * A charge, a failed charge or a cancellation arrives as a signed webhook. Dunning then moves an
 * unpaid restaurant along a schedule, with an email at each step:
 *
 *   active -> past_due -> grace -> suspended          (a payment failed)
 *   trial  -> expired  ->          suspended          (the trial ended unpaid)
 *
 * Suspension pauses new guest orders only. Tables that are already open can still be served,
 * billed and closed, so no money is stranded (Tech_8.6.1). A payment at any step puts the
 * restaurant back to active.
 *
 * The day counts are the safest defaults. They are product decisions the owner can change
 * (braindump A60).
 */
export const DUNNING = {
  /** Days in `past_due` before `grace`. */
  pastDueDays: 3,
  /** Days in `grace` before `suspended`. */
  graceDays: 7,
  /** Days after a trial ends before `suspended`. */
  expiredDays: 7,
  /** How long after a period ends we wait for the provider's webhook before calling it unpaid. */
  periodEndSlackDays: 2,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

const NOTICE_FOR_STATUS: Partial<Record<SubscriptionStatus, string>> = {
  past_due: "payment_failed",
  grace: "grace",
  suspended: "suspended",
  expired: "trial_ended",
};

function systemScope(orgId: string) {
  // Both settings at once: the restaurant's own rows (tenant policies) and the system-wide
  // tables the lifecycle needs (system policies).
  return { orgId, branchIds: "*" as const, system: true };
}

/* ---------- Announcing a state ---------- */

type SubscriptionRow = typeof subscriptions.$inferSelect;

function deadlineFor(sub: SubscriptionRow): string | undefined {
  const changed = sub.statusChangedAt.getTime();
  if (sub.status === "past_due") return formatInZone(new Date(changed + DUNNING.pastDueDays * DAY_MS), "Asia/Kolkata", { dateStyle: "medium" });
  if (sub.status === "grace") return formatInZone(new Date(changed + DUNNING.graceDays * DAY_MS), "Asia/Kolkata", { dateStyle: "medium" });
  if (sub.status === "expired") return formatInZone(new Date(changed + DUNNING.expiredDays * DAY_MS), "Asia/Kolkata", { dateStyle: "medium" });
  return undefined;
}

/**
 * Emails the restaurant about its current state once (`notice_sent_for`). Restaurants suspended by
 * the platform get the lifecycle mail from the suspend action instead.
 */
export async function announceSubscriptionStatus(tx: Tx, sub: SubscriptionRow): Promise<boolean> {
  const kind = NOTICE_FOR_STATUS[sub.status as SubscriptionStatus];
  if (!kind || sub.noticeSentFor === sub.status) return false;
  if (sub.status === "suspended" && sub.suspendedBy === "platform") {
    await tx
      .update(subscriptions)
      .set({ noticeSentFor: sub.status })
      .where(eq(subscriptions.id, sub.id));
    return false;
  }
  await emitEvent(tx, {
    organizationId: sub.organizationId,
    type: "subscription.notice",
    aggregateType: "subscription",
    aggregateId: sub.id,
    payload: { kind, deadline: deadlineFor(sub) },
    dedupeKey: `sub-notice:${sub.id}:${sub.status}:${sub.statusChangedAt.toISOString()}`,
  });
  await tx
    .update(subscriptions)
    .set({ noticeSentFor: sub.status })
    .where(eq(subscriptions.id, sub.id));
  return true;
}

async function moveTo(
  tx: Tx,
  sub: SubscriptionRow,
  status: SubscriptionStatus,
  extra: Partial<typeof subscriptions.$inferInsert> = {},
): Promise<SubscriptionRow> {
  const now = new Date();
  const [updated] = await tx
    .update(subscriptions)
    .set({ status, statusChangedAt: now, updatedAt: now, noticeSentFor: null, ...extra })
    .where(and(eq(subscriptions.id, sub.id), eq(subscriptions.status, sub.status)))
    .returning();
  if (!updated) return sub;
  await audit(tx, {
    organizationId: sub.organizationId,
    actor: { type: "system" },
    action: "subscription.status_changed",
    entity: { type: "subscription", id: sub.id },
    before: { status: sub.status },
    after: { status },
  });
  return updated;
}

async function setOrganizationStatus(tx: Tx, orgId: string, status: "active" | "suspended") {
  await tx
    .update(organizations)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(organizations.id, orgId), ne(organizations.status, "pending_deletion")));
}

/* ---------- Webhooks (Tech_8.3.2) ---------- */

async function applyEvent(event: NormalisedBillingEvent): Promise<"applied" | "ignored"> {
  return withScope(systemScope(event.organizationId), async (tx) => {
    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, event.organizationId))
      .for("update");
    if (!sub) return "ignored";
    const providerSubscriptionId = event.providerSubscriptionId ?? sub.providerSubscriptionId;

    if (event.type === "subscription.charged") {
      const wasUnpaid = ["past_due", "grace", "suspended", "expired", "cancelled"].includes(sub.status);
      const [plan] = await tx.select({ name: plans.name }).from(plans).where(eq(plans.id, sub.planId)).limit(1);
      if (sub.suspendedBy === "platform") {
        // The platform suspended this restaurant. A payment is recorded and invoiced, but only
        // the platform can lift that kind of suspension.
        await tx
          .update(subscriptions)
          .set({
            currentPeriodStart: new Date(event.periodStart),
            currentPeriodEnd: new Date(event.periodEnd),
            providerSubscriptionId,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.id, sub.id));
      } else {
        await moveTo(tx, sub, "active", {
          currentPeriodStart: new Date(event.periodStart),
          currentPeriodEnd: new Date(event.periodEnd),
          providerSubscriptionId,
          suspendedBy: null,
          cancelAtPeriodEnd: false,
        });
        await setOrganizationStatus(tx, sub.organizationId, "active");
      }
      await issueServiceInvoice(tx, {
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        description: `${plan?.name ?? "Kaleva"} plan, ${sub.billingCycle}`,
        totalPaise: event.amountPaise,
        periodStart: new Date(event.periodStart),
        periodEnd: new Date(event.periodEnd),
        providerPaymentId: event.providerPaymentId,
      });
      await audit(tx, {
        organizationId: sub.organizationId,
        actor: { type: "system" },
        action: "subscription.payment_received",
        entity: { type: "subscription", id: sub.id },
        after: { amountPaise: event.amountPaise, providerPaymentId: event.providerPaymentId },
      });
      if (wasUnpaid && sub.suspendedBy !== "platform") {
        await emitEvent(tx, {
          organizationId: sub.organizationId,
          type: "subscription.notice",
          aggregateType: "subscription",
          aggregateId: sub.id,
          payload: { kind: "reactivated" },
          dedupeKey: `sub-notice:${sub.id}:recovered:${event.providerPaymentId}`,
        });
      }
      return "applied";
    }

    if (event.type === "subscription.payment_failed") {
      if (sub.status === "active" || sub.status === "trial") {
        const next = await moveTo(tx, sub, "past_due", { providerSubscriptionId });
        await audit(tx, {
          organizationId: sub.organizationId,
          actor: { type: "system" },
          action: "subscription.payment_failed",
          entity: { type: "subscription", id: sub.id },
          after: { reason: event.reason },
        });
        await announceSubscriptionStatus(tx, next);
      }
      return "applied";
    }

    // cancelled at the provider: service runs to the end of the paid period
    if (sub.status !== "cancelled" && sub.status !== "suspended") {
      await moveTo(tx, sub, "cancelled", { cancelAtPeriodEnd: true });
      await audit(tx, {
        organizationId: sub.organizationId,
        actor: { type: "system" },
        action: "subscription.cancelled",
        entity: { type: "subscription", id: sub.id },
      });
    }
    return "applied";
  });
}

export type WebhookResult =
  | { outcome: "applied" | "ignored" | "duplicate"; eventId: string }
  | { outcome: "unparsed" };

/**
 * Receives one billing webhook (Tech_8.3.2). The caller passes the raw body and the signature
 * header. Verifies the signature first, records the event once per provider and event id, applies
 * it, and marks it processed. A repeated delivery of a processed event changes nothing; one that
 * failed earlier is applied again.
 */
export const handleBillingWebhook = defineService(
  "subscriptions.handleBillingWebhook",
  async (rawBody: string, signature: string | null): Promise<WebhookResult> => {
    const secret = serverEnv().BILLING_WEBHOOK_SECRET;
    if (!secret) {
      throw new AppError("unavailable", "Billing webhooks are not configured.");
    }
    const provider = getBillingProvider();
    if (!signature || !provider.verifyWebhookSignature(rawBody, signature, secret)) {
      throw AppError.unauthenticated("The signature is not valid.");
    }
    const event = provider.parseWebhook(rawBody);
    if (!event) return { outcome: "unparsed" };

    const recorded = await forSystem((tx) =>
      recordWebhookEvent(tx, {
        provider: provider.name,
        eventId: event.id,
        eventType: event.type,
        payload: rawBody,
      }),
    );
    if (recorded.status === "processed") return { outcome: "duplicate", eventId: event.id };

    try {
      const outcome = await applyEvent(event);
      await forSystem((tx) => markWebhookProcessed(tx, recorded.id));
      return { outcome, eventId: event.id };
    } catch (error) {
      await forSystem((tx) =>
        markWebhookProcessed(tx, recorded.id, error instanceof Error ? error.message.slice(0, 500) : "failed"),
      ).catch(() => undefined);
      throw error;
    }
  },
  { tenantScoped: false },
);

/* ---------- Dunning (Tech_8.3.3) ---------- */

export type DunningResult = { moved: number; announced: number; reactivated: number };

async function dueSubscriptions(now: Date) {
  const periodEndCutoff = new Date(now.getTime() - DUNNING.periodEndSlackDays * DAY_MS);
  const pastDueCutoff = new Date(now.getTime() - DUNNING.pastDueDays * DAY_MS);
  const graceCutoff = new Date(now.getTime() - DUNNING.graceDays * DAY_MS);
  const expiredCutoff = new Date(now.getTime() - DUNNING.expiredDays * DAY_MS);
  return forSystem((tx) =>
    tx
      .select({ id: subscriptions.id, organizationId: subscriptions.organizationId })
      .from(subscriptions)
      .where(
        or(
          and(eq(subscriptions.status, "trial"), lte(subscriptions.trialEndsAt, now)),
          and(
            eq(subscriptions.status, "active"),
            sql`${subscriptions.providerSubscriptionId} is not null`,
            lte(subscriptions.currentPeriodEnd, periodEndCutoff),
          ),
          and(eq(subscriptions.status, "past_due"), lte(subscriptions.statusChangedAt, pastDueCutoff)),
          and(eq(subscriptions.status, "grace"), lte(subscriptions.statusChangedAt, graceCutoff)),
          and(eq(subscriptions.status, "expired"), lte(subscriptions.statusChangedAt, expiredCutoff)),
          and(eq(subscriptions.status, "cancelled"), lte(subscriptions.currentPeriodEnd, now)),
        ),
      )
      .limit(200),
  );
}

/** The next state for a subscription at `now`, or null when it is not yet due. Pure, so it can be tested. */
export function nextDunningState(
  sub: Pick<SubscriptionRow, "status" | "trialEndsAt" | "currentPeriodEnd" | "statusChangedAt" | "providerSubscriptionId">,
  now: Date,
): SubscriptionStatus | null {
  const since = now.getTime() - sub.statusChangedAt.getTime();
  switch (sub.status) {
    case "trial":
      return sub.trialEndsAt && sub.trialEndsAt <= now ? "expired" : null;
    case "active":
      return sub.providerSubscriptionId &&
        sub.currentPeriodEnd.getTime() <= now.getTime() - DUNNING.periodEndSlackDays * DAY_MS
        ? "past_due"
        : null;
    case "past_due":
      return since >= DUNNING.pastDueDays * DAY_MS ? "grace" : null;
    case "grace":
      return since >= DUNNING.graceDays * DAY_MS ? "suspended" : null;
    case "expired":
      return since >= DUNNING.expiredDays * DAY_MS ? "suspended" : null;
    case "cancelled":
      return sub.currentPeriodEnd <= now ? "expired" : null;
    default:
      return null;
  }
}

/**
 * The daily dunning run. Moves each due subscription one step, announces every state once, and
 * puts back restaurants that were suspended for non-payment but have paid since. Safe to run
 * repeatedly or at the same time: each move is guarded by the state it expects.
 */
export const runDunning = defineService(
  "subscriptions.runDunning",
  async (now: Date = new Date()): Promise<DunningResult> => {
    const result: DunningResult = { moved: 0, announced: 0, reactivated: 0 };

    for (const due of await dueSubscriptions(now)) {
      try {
        await withScope(systemScope(due.organizationId), async (tx) => {
          const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, due.id)).for("update");
          if (!sub) return;
          const next = nextDunningState(sub, now);
          if (!next) return;
          const moved = await moveTo(tx, sub, next, next === "suspended" ? { suspendedBy: "billing" } : {});
          if (moved.status !== next) return;
          if (next === "suspended") await setOrganizationStatus(tx, sub.organizationId, "suspended");
          result.moved += 1;
        });
      } catch (error) {
        logger.error("dunning step failed", {
          subscriptionId: due.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    // Announce any state that has not been announced yet (also repairs a missed announcement).
    const unannounced = await forSystem((tx) =>
      tx
        .select({ id: subscriptions.id, organizationId: subscriptions.organizationId })
        .from(subscriptions)
        .where(
          and(
            inArray(subscriptions.status, ["past_due", "grace", "suspended", "expired"]),
            or(isNull(subscriptions.noticeSentFor), ne(subscriptions.noticeSentFor, subscriptions.status)),
          ),
        )
        .limit(200),
    );
    for (const row of unannounced) {
      await withScope(systemScope(row.organizationId), async (tx) => {
        const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, row.id)).for("update");
        if (sub && (await announceSubscriptionStatus(tx, sub))) result.announced += 1;
      });
    }

    // Repair: suspended for non-payment, but the subscription is active again.
    const orphaned = await forSystem((tx) =>
      tx
        .select({ organizationId: subscriptions.organizationId })
        .from(subscriptions)
        .innerJoin(organizations, eq(organizations.id, subscriptions.organizationId))
        .where(and(eq(subscriptions.status, "active"), eq(organizations.status, "suspended"), isNull(subscriptions.suspendedBy)))
        .limit(200),
    );
    for (const row of orphaned) {
      await withScope(systemScope(row.organizationId), async (tx) => {
        await setOrganizationStatus(tx, row.organizationId, "active");
      });
      result.reactivated += 1;
    }
    return result;
  },
  { tenantScoped: false },
);

/** The price a restaurant would pay for its plan and cycle, used when showing the bill. */
export async function priceFor(tx: Tx, planId: string, cycle: "monthly" | "annual"): Promise<number | null> {
  const [row] = await tx
    .select({ pricePaise: planPrices.pricePaise })
    .from(planPrices)
    .where(and(eq(planPrices.planId, planId), eq(planPrices.billingCycle, cycle), eq(planPrices.active, true)))
    .limit(1);
  return row?.pricePaise ?? null;
}
