import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { registerOutboxConsumer } from "@/lib/outbox";
import { businessDate } from "@/lib/time";
import { usageRecords } from "./schema";

/**
 * Usage tracking (Tech_8.5). Orders are counted from `order.created` outbox events, so counting never slows or breaks the
 * order itself (Tech_8.5.1). The counts are statistics for the Super Admin overview. Kaleva does not limit orders, staff,
 * tables or menu items, so nothing here ever stops anyone from working.
 */

/** The calendar month an instant belongs to in India, for example "2026-10". */
export function usagePeriod(at: Date = new Date()): string {
  return businessDate(at, "Asia/Kolkata", "00:00").slice(0, 7);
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
