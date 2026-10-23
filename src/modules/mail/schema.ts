import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAtOnly, id, organizationId, timestamps } from "../../lib/db/columns";
import { systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

export const EMAIL_JOB_STATUSES = ["queued", "sending", "sent", "failed", "skipped"] as const;
export type EmailJobStatus = (typeof EMAIL_JOB_STATUSES)[number];

/** `critical` mail (security, billing, account lifecycle) has no unsubscribe link. `digest` mail has one. */
export const EMAIL_CATEGORIES = ["critical", "digest"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const EMAIL_AUDIENCES = ["org_admins", "user"] as const;
export type EmailAudience = (typeof EMAIL_AUDIENCES)[number];

/**
 * The email job queue (Tech_7.6.1). A job is created from an outbox event by a consumer, never
 * inside the order transaction (Tech_7.6.3). `dedupe_key` is unique, so one event sends one
 * message even if the event is delivered twice. Recipients are resolved when the job runs, so a
 * person who left the team is not mailed, and their address is not copied into the queue.
 * Only background jobs read or write this table (`forSystem`); no restaurant screen does.
 */
export const emailJobs = pgTable(
  "email_jobs",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    template: text("template").notNull(),
    audience: text("audience").notNull(),
    /** For audience `user`: the one person to mail. */
    userId: uuid("user_id"),
    category: text("category").notNull(),
    /** Template parameters. Never contains an email address, a token or a secret. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** SHA-256 of each address already mailed, so a retry never mails the same person twice. */
    deliveredTo: jsonb("delivered_to").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("email_jobs_dedupe_uq").on(t.dedupeKey),
    index("email_jobs_due_idx").on(t.status, t.nextAttemptAt),
    index("email_jobs_org_idx").on(t.organizationId, t.createdAt),
    check("email_jobs_status_chk", sql`${t.status} in ('queued', 'sending', 'sent', 'failed', 'skipped')`),
    check("email_jobs_audience_chk", sql`${t.audience} in ('org_admins', 'user')`),
    check("email_jobs_category_chk", sql`${t.category} in ('critical', 'digest')`),
    check("email_jobs_user_chk", sql`${t.audience} <> 'user' or ${t.userId} is not null`),
    ...systemPolicies("email_jobs"),
  ],
);

/** A person who asked to stop one kind of digest for one restaurant. Keyed by a hash of the address. */
export const emailUnsubscribes = pgTable(
  "email_unsubscribes",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    emailHash: text("email_hash").notNull(),
    category: text("category").notNull(),
    ...createdAtOnly(),
  },
  (t) => [
    uniqueIndex("email_unsubscribes_uq").on(t.organizationId, t.emailHash, t.category),
    check("email_unsubscribes_category_chk", sql`${t.category} = 'digest'`),
    ...tenantPolicies("email_unsubscribes"),
    ...systemPolicies("email_unsubscribes"),
  ],
);
