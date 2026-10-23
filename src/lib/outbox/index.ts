import type { Tx } from "../db/client";
import { outboxEvents } from "./schema";

export type OutboxEventInput = {
  organizationId: string;
  branchId?: string | null;
  /** Dotted event name, for example `order.confirmed`. */
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  /** Consumers such as email jobs use this to send once even if the event is delivered twice. */
  dedupeKey?: string;
};

/**
 * Writes an event in the caller's transaction (Tech_0.7.4). The event exists if and only if the
 * state change it describes was committed. Delivery happens afterwards (Tech_5.5).
 */
export async function emitEvent(tx: Tx, event: OutboxEventInput): Promise<string> {
  const [row] = await tx
    .insert(outboxEvents)
    .values({
      organizationId: event.organizationId,
      branchId: event.branchId ?? null,
      type: event.type,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      payload: event.payload,
      dedupeKey: event.dedupeKey ?? null,
    })
    .returning({ id: outboxEvents.id });
  if (!row) throw new Error("Outbox insert returned no row");
  return row.id;
}

export { outboxEvents };

export {
  clearOutboxConsumers,
  outboxConsumersFor,
  registerOutboxConsumer,
  type OutboxConsumer,
  type OutboxEventRow,
} from "./consumers";
