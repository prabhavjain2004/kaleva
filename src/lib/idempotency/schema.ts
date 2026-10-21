import { index, jsonb, pgTable, text, timestamp, uniqueIndex, integer } from "drizzle-orm/pg-core";
import { id, createdAtOnly } from "../db/columns";

/**
 * Idempotency records (Tech_0.7.3). Infrastructure table, not tenant-owned: the scope
 * string carries the tenant (for example `order:<tableId>`), so a key can never collide
 * across tenants. Rows expire and are removed by a cleanup job.
 */
export const idempotencyRecords = pgTable(
  "idempotency_records",
  {
    id: id(),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    /** Null while the first request is still running inside its transaction. */
    responseStatus: integer("response_status"),
    response: jsonb("response"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...createdAtOnly(),
  },
  (t) => [
    uniqueIndex("idempotency_scope_key_uq").on(t.scope, t.key),
    index("idempotency_expires_idx").on(t.expiresAt),
  ],
);
