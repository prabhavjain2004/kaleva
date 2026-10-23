import { and, isNull, lte, sql } from "drizzle-orm";
import { forSystem } from "@/lib/db/scope";
import { logger } from "@/lib/observability/logger";
import {
  getRealtime,
  ordersChannel,
  sessionChannel,
  ticketsChannel,
} from "@/lib/realtime";
import { outboxConsumersFor } from "./consumers";
import { outboxEvents } from "./schema";

/**
 * Sweeps unprocessed outbox events and dispatches them to realtime / background jobs (Tech_5.5.2).
 * Uses FOR UPDATE SKIP LOCKED so multiple workers never process the same event concurrently.
 */
export async function dispatchPendingOutboxEvents(limit = 50): Promise<number> {
  return forSystem(async (tx) => {
    const now = new Date();

    const pending = await tx
      .select()
      .from(outboxEvents)
      .where(
        and(
          isNull(outboxEvents.dispatchedAt),
          lte(outboxEvents.nextAttemptAt, now),
        ),
      )
      .limit(limit)
      .for("update", { skipLocked: true });

    if (pending.length === 0) return 0;

    const realtime = getRealtime();
    let dispatchedCount = 0;

    for (const event of pending) {
      try {
        const payload = (event.payload as Record<string, unknown>) ?? {};
        const orgId = event.organizationId;
        const branchId = event.branchId;

        // Route to appropriate realtime channels (Tech_5.5.3)
        if (branchId) {
          if (event.type.startsWith("order.")) {
            await realtime.publish(ordersChannel(orgId, branchId), event.type, {
              orderId: event.aggregateId,
              ...payload,
            });
            if (payload.tableSessionId) {
              await realtime.publish(
                sessionChannel(String(payload.tableSessionId)),
                event.type,
                { orderId: event.aggregateId, ...payload },
              );
            }
          } else if (event.type.startsWith("ticket.")) {
            const stationId = payload.stationId ? String(payload.stationId) : null;
            await realtime.publish(
              ticketsChannel(orgId, branchId, stationId),
              event.type,
              { ticketId: event.aggregateId, ...payload },
            );
            await realtime.publish(ordersChannel(orgId, branchId), event.type, {
              ticketId: event.aggregateId,
              ...payload,
            });
          } else if (event.type.startsWith("service_request.")) {
            await realtime.publish(ordersChannel(orgId, branchId), event.type, {
              requestId: event.aggregateId,
              ...payload,
            });
            if (payload.tableSessionId) {
              await realtime.publish(
                sessionChannel(String(payload.tableSessionId)),
                event.type,
                payload,
              );
            }
          } else if (event.type.startsWith("session.")) {
            await realtime.publish(ordersChannel(orgId, branchId), event.type, {
              sessionId: event.aggregateId,
              ...payload,
            });
            await realtime.publish(
              sessionChannel(event.aggregateId),
              event.type,
              payload,
            );
          }
        }

        // Other consumers (email jobs, usage counts). Each runs in a savepoint, so one that fails
        // undoes only its own writes and the event is retried with backoff.
        for (const consumer of outboxConsumersFor(event.type)) {
          await tx.transaction(async (sp) => consumer.handle(sp, event));
          // A consumer may work inside the event's restaurant. Leave the next one a clean slate.
          await tx.execute(
            sql`select set_config('app.org_id', '', true), set_config('app.branch_ids', '', true)`,
          );
        }

        await tx
          .update(outboxEvents)
          .set({ dispatchedAt: now })
          .where(sql`id = ${event.id}`);

        dispatchedCount++;
      } catch (err) {
        logger.error("Outbox dispatch failure", { eventId: event.id, error: String(err) });

        const attempts = event.attempts + 1;
        // Exponential backoff: 2s, 4s, 8s, 16s, up to 1 hour
        const delaySeconds = Math.min(Math.pow(2, attempts), 3600);
        const nextAttempt = new Date(Date.now() + delaySeconds * 1000);

        await tx
          .update(outboxEvents)
          .set({
            attempts,
            nextAttemptAt: nextAttempt,
            lastError: String(err),
          })
          .where(sql`id = ${event.id}`);
      }
    }

    return dispatchedCount;
  });
}
