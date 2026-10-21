import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { id, createdAtOnly, organizationId } from "../db/columns";

/**
 * Transactional outbox (Tech_0.7.4, Tech_5.5.1). A state change and the event it causes are
 * written in the same transaction. Delivery to realtime, email and jobs happens afterwards.
 * Tenant-owned; row-level security and the organisation foreign key are added in Phase 1.
 */
export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: id(),
    organizationId: organizationId(),
    branchId: uuid("branch_id"),
    type: text("type").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** Deduplication key for consumers such as email jobs. */
    dedupeKey: text("dedupe_key"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    lastError: text("last_error"),
    ...createdAtOnly(),
  },
  (t) => [
    index("outbox_pending_idx").on(t.nextAttemptAt),
    index("outbox_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);
