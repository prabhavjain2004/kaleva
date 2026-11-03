import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { branchId, id, organizationId, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies } from "../../lib/db/rls";
import { users } from "../identity/schema";
import { tables } from "../tables/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * Bookings and the waitlist (issue #81). Staff enter them; guests do not book themselves yet and no message is sent. The guest's
 * phone is encrypted like every other phone and is shown masked. A booking can hold a table for a stretch of time; two bookings for
 * one table may not overlap (the rule runs under a lock on the table row, in `service.ts`).
 */
export const RESERVATION_STATUSES = ["booked", "arrived", "seated", "completed", "cancelled", "no_show"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const WAITLIST_STATUSES = ["waiting", "seated", "left"] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export const reservations = pgTable(
  "reservations",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    /** The table held for this booking. Null until staff pick one. */
    tableId: uuid("table_id"),
    guestName: text("guest_name").notNull(),
    /** AES-256-GCM, never plain text. */
    phone: text("phone").notNull(),
    phoneLast4: text("phone_last4").notNull(),
    partySize: integer("party_size").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("booked"),
    notes: text("notes"),
    /** The table session opened when the guests were seated, so the booking can be traced to the bill. */
    seatedSessionId: uuid("seated_session_id"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    foreignKey({ name: "reservations_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    foreignKey({ name: "reservations_table_org_fk", columns: [t.tableId, t.organizationId], foreignColumns: [tables.id, tables.organizationId] }),
    check("reservations_status_chk", sql`${t.status} in ('booked', 'arrived', 'seated', 'completed', 'cancelled', 'no_show')`),
    check("reservations_party_chk", sql`${t.partySize} between 1 and 100`),
    check("reservations_time_chk", sql`${t.endsAt} > ${t.startsAt}`),
    index("reservations_branch_start_idx").on(t.branchId, t.startsAt),
    index("reservations_table_start_idx").on(t.tableId, t.startsAt),
    ...branchPolicies("reservations"),
    ...platformReadPolicies("reservations"),
  ],
);

export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    guestName: text("guest_name").notNull(),
    /** AES-256-GCM, never plain text. */
    phone: text("phone").notNull(),
    phoneLast4: text("phone_last4").notNull(),
    partySize: integer("party_size").notNull(),
    /** The wait staff told the guest, in minutes. A promise made by a person, not worked out by the system. */
    quotedWaitMinutes: integer("quoted_wait_minutes"),
    status: text("status").notNull().default("waiting"),
    seatedSessionId: uuid("seated_session_id"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    foreignKey({ name: "waitlist_entries_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    check("waitlist_entries_status_chk", sql`${t.status} in ('waiting', 'seated', 'left')`),
    check("waitlist_entries_party_chk", sql`${t.partySize} between 1 and 100`),
    check("waitlist_entries_quote_chk", sql`${t.quotedWaitMinutes} is null or ${t.quotedWaitMinutes} between 0 and 600`),
    index("waitlist_entries_branch_status_idx").on(t.branchId, t.status, t.createdAt),
    ...branchPolicies("waitlist_entries"),
    ...platformReadPolicies("waitlist_entries"),
  ],
);
