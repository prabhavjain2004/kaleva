import type { Tx } from "../db/client";
import type { outboxEvents } from "./schema";

/**
 * Consumers of outbox events (Tech_5.5.2, Tech_7.6.3). The dispatcher hands each event to every
 * consumer that wants it, inside the same transaction that marks the event dispatched. A consumer
 * must therefore be idempotent per event and fast: it writes rows (an email job, a usage count)
 * and does its slow work later. Email and other notifications never run inside the order
 * transaction. They are triggered from here (Tech_7.6.3).
 *
 * Modules register their consumers with `registerOutboxConsumer`. Registration is explicit and
 * repeated calls with the same name replace the earlier one, so there is no import-time magic.
 */
export type OutboxEventRow = typeof outboxEvents.$inferSelect;

export type OutboxConsumer = {
  name: string;
  handles: (type: string) => boolean;
  handle: (tx: Tx, event: OutboxEventRow) => Promise<void>;
};

const registry = new Map<string, OutboxConsumer>();

export function registerOutboxConsumer(consumer: OutboxConsumer): void {
  registry.set(consumer.name, consumer);
}

export function outboxConsumersFor(type: string): OutboxConsumer[] {
  return [...registry.values()].filter((c) => c.handles(type));
}

/** Tests only. */
export function clearOutboxConsumers(): void {
  registry.clear();
}
