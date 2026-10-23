import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { registerOutboxConsumer } from "@/lib/outbox";
import { businessDate } from "@/lib/time";
import { plans, subscriptions, usageRecords } from "./schema";

/**
 * Usage tracking and limits (Tech_8.5).
 *
 * Orders are counted from `order.created` outbox events, so counting never slows or breaks the
 * order itself (Tech_8.5.1). Outlets and team members are counted live when they are needed.
 *
 * Limits (Tech_8.5.2): reaching the plan's number of orders is a soft limit. The restaurant sees
 * a warning and an email. Going 10% past it is the hard limit, and only then does a *new* table
 * session stop being accepted. A session that is already open can always keep ordering, be billed
 * and be paid, so a limit never strands a table (braindump A60).
 */
export const HARD_LIMIT_MARGIN_PCT = 10;

/** The calendar month an instant belongs to in India, for example "2026-10". */
export function usagePeriod(at: Date = new Date()): string {
  return businessDate(at, "Asia/Kolkata", "00:00").slice(0, 7);
}

export function hardLimit(softLimit: number): number {
  return Math.ceil(softLimit * (1 + HARD_LIMIT_MARGIN_PCT / 100));
}

export async function incrementUsage(
  tx: Tx,
  organizationId: string,
  metric: "monthly_orders",
  period: string,
  by = 1,
): Promise<void> {
  await tx
    .insert(usageRecords)
    .values({ organizationId, metric, period, count: by })
    .onConflictDoUpdate({
      target: [usageRecords.organizationId, usageRecords.metric, usageRecords.period],
      set: { count: sql`${usageRecords.count} + ${by}`, updatedAt: new Date() },
    });
}

/** Call at the start of any job route that dispatches outbox events. Safe to call repeatedly. */
export function registerUsageConsumer(): void {
  registerOutboxConsumer({
    name: "usage",
    handles: (type) => type === "order.created",
    handle: async (tx, event) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      // Practice orders from the setup checklist are not counted (Tech_2.7.2).
      if (payload.isTest === true) return;
      await incrementUsage(tx, event.organizationId, "monthly_orders", usagePeriod(event.createdAt));
    },
  });
}

/**
 * Stops a *new* table session when the restaurant is past the hard order limit. Reads inside the
 * caller's transaction, which is already scoped to the restaurant. Never called for an open
 * session, so orders and payments in flight are not interrupted.
 */
export async function assertNewSessionAllowed(tx: Tx, organizationId: string): Promise<void> {
  const [sub] = await tx
    .select({
      maxMonthlyOrders: plans.maxMonthlyOrders,
    })
    .from(subscriptions)
    .innerJoin(plans, eq(plans.id, subscriptions.planId))
    .where(eq(subscriptions.organizationId, organizationId))
    .limit(1);
  // No subscription row yet means a brand-new restaurant on the default trial: nothing to enforce.
  if (!sub) return;

  const [used] = await tx
    .select({ count: usageRecords.count })
    .from(usageRecords)
    .where(
      and(
        eq(usageRecords.organizationId, organizationId),
        eq(usageRecords.metric, "monthly_orders"),
        eq(usageRecords.period, usagePeriod()),
      ),
    )
    .limit(1);
  if ((used?.count ?? 0) >= hardLimit(sub.maxMonthlyOrders)) {
    throw AppError.rule(
      "Online ordering is paused for this restaurant right now. Please ask a member of staff.",
      { details: { reason: "order_limit_reached" } },
    );
  }
}

