import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { platformReadPolicies, systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Integrations (Tech_9.6, PRD_9.6, UX_9.6): API keys, outbound webhooks and what is connected. Only
 * integrations with a formal interface are built, each after a written feasibility review
 * (docs/integrations-feasibility.md). Zomato is excluded.
 */
export const API_KEY_SCOPES = ["read:sales", "print:bridge"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/**
 * A key is shown once when it is made. Only a hash is stored, and the first characters (the
 * prefix) so people can tell keys apart.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    scopes: text("scopes").array().notNull(),
    /** The outlet a print-bridge key may read. Empty for restaurant-wide keys. */
    branchId: uuid("branch_id"),
    createdById: uuid("created_by_id").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("api_keys_hash_uq").on(t.keyHash),
    index("api_keys_org_idx").on(t.organizationId),
    ...tenantPolicies("api_keys"),
    // The key is presented without a signed-in person, so the lookup by hash runs under the system scope.
    ...systemPolicies("api_keys"),
    ...platformReadPolicies("api_keys"),
  ],
);

export const WEBHOOK_EVENTS = [
  "order.created",
  "order.status_changed",
  "bill.paid",
  "daily_close.closed",
] as const;
export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    /** Signs each delivery. Encrypted at rest; shown once when the endpoint is made. */
    secretEncrypted: text("secret_encrypted").notNull(),
    events: text("events").array().notNull(),
    description: text("description"),
    active: boolean("active").notNull().default(true),
    /** Deliveries that failed in a row. The endpoint is switched off at the limit. */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    createdById: uuid("created_by_id").notNull(),
    ...timestamps(),
  },
  (t) => [
    unique("webhook_endpoints_id_org_uq").on(t.id, t.organizationId),
    index("webhook_endpoints_org_idx").on(t.organizationId, t.active),
    check("webhook_endpoints_url_chk", sql`${t.url} ~ '^https://'`),
    ...tenantPolicies("webhook_endpoints"),
    ...systemPolicies("webhook_endpoints"),
    ...platformReadPolicies("webhook_endpoints"),
  ],
);

export const DELIVERY_STATUSES = ["queued", "delivered", "failed"] as const;

/** One event for one endpoint. Created from an outbox event and sent by a job with retries and backoff. */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    endpointId: uuid("endpoint_id").notNull(),
    eventType: text("event_type").notNull(),
    /** The outbox event id, so one event is delivered to one endpoint once. */
    eventId: text("event_id").notNull(),
    body: text("body").notNull(),
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    responseStatus: integer("response_status"),
    lastError: text("last_error"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("webhook_deliveries_once_uq").on(t.endpointId, t.eventId),
    index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    check("webhook_deliveries_status_chk", sql`${t.status} in ('queued', 'delivered', 'failed')`),
    ...tenantPolicies("webhook_deliveries"),
    ...systemPolicies("webhook_deliveries"),
    ...platformReadPolicies("webhook_deliveries"),
  ],
);
