import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, paise, timestamps, createdAtOnly } from "../../lib/db/columns";
import { isTestColumn } from "../../lib/db/test-flag";
import {
  branchPolicies,
  currentOrg,
  kalevaApp,
  platformReadPolicies,
  systemPolicies,
} from "../../lib/db/rls";
import { customerUsers } from "../identity/schema";
import { stations } from "../stations/schema";
import { tables } from "../tables/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * Table sessions, participants, orders (Tech_4.5 to Tech_4.7). Internally each occupied table is a shared room;
 * customers never see that word. Every table here carries its organisation and outlet, and every foreign key that
 * points at another tenant table names the organisation too, so a row can never point at another restaurant's row.
 */

export const SESSION_STATUSES = ["open", "bill_requested", "closed"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];
export const CLOSE_REASONS = ["paid", "staff_closed", "no_billable_orders"] as const;

export const tableSessions = pgTable(
  "table_sessions",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    tableId: uuid("table_id").notNull(),
    status: text("status").notNull().default("open"),
    closeReason: text("close_reason"),
    closeNote: text("close_note"),
    closedBy: uuid("closed_by"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** Set once the manager has been told this session has been open for a long time (Tech_4.6.4). */
    staleAlertedAt: timestamp("stale_alerted_at", { withTimezone: true }),
    /** Recorded when a session is closed manually with unpaid amount (Tech_5.8.3). */
    unpaidPaise: paise("unpaid_paise").notNull().default(0),
    /**
     * A solo session belongs to one walk-up or takeaway order and is never shared. Many can be live on the same hidden
     * service point, so the one-live-session rule below leaves them out.
     */
    solo: boolean("solo").notNull().default(false),
    isTest: isTestColumn(),
    ...timestamps(),
  },
  (t) => [
    unique("table_sessions_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "table_sessions_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "table_sessions_table_org_fk",
      columns: [t.tableId, t.organizationId],
      foreignColumns: [tables.id, tables.organizationId],
    }).onDelete("cascade"),
    // One live session per table, enforced by the database (HLD_4.6.3).
    uniqueIndex("table_sessions_one_live_uq")
      .on(t.tableId)
      .where(sql`${t.status} <> 'closed' and not ${t.solo}`),
    index("table_sessions_branch_status_idx").on(t.branchId, t.status),
    index("table_sessions_org_idx").on(t.organizationId, t.openedAt),
    check("table_sessions_status_chk", sql`${t.status} in ('open', 'bill_requested', 'closed')`),
    check(
      "table_sessions_reason_chk",
      sql`${t.closeReason} is null or ${t.closeReason} in ('paid', 'staff_closed', 'no_billable_orders')`,
    ),
    check("table_sessions_closed_chk", sql`(${t.status} = 'closed') = (${t.closedAt} is not null)`),
    ...branchPolicies("table_sessions"),
    // The stale-session alert job sweeps every restaurant (Tech_4.6.4).
    ...systemPolicies("table_sessions"),
    ...platformReadPolicies("table_sessions"),
  ],
);

/**
 * One row per phone in a session (Tech_4.5.2). The phone is encrypted at rest and matched through a keyed hash. It is
 * stored as unverified contact detail and is never used to recognise people across visits (HLD_4.5.3).
 */
export const sessionParticipants = pgTable(
  "session_participants",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    tableSessionId: uuid("table_session_id").notNull(),
    displayName: text("display_name").notNull(),
    phoneEncrypted: text("phone_encrypted").notNull(),
    phoneHash: text("phone_hash").notNull(),
    phoneVerified: boolean("phone_verified").notNull().default(false),
    verificationMethod: text("verification_method"),
    /** The Google account the person signed in with to order (Tech_4.5.6). Null for orders placed without sign-in. */
    customerUserId: uuid("customer_user_id").references(() => customerUsers.id, {
      onDelete: "set null",
    }),
    /** SHA-256 of the 256-bit participant token held in the customer's cookie (Tech_4.5.4). */
    deviceTokenHash: text("device_token_hash").notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    unique("session_participants_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "session_participants_session_org_fk",
      columns: [t.tableSessionId, t.organizationId],
      foreignColumns: [tableSessions.id, tableSessions.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("session_participants_token_uq").on(t.deviceTokenHash),
    index("session_participants_session_idx").on(t.tableSessionId),
    index("session_participants_phone_idx").on(t.organizationId, t.phoneHash),
    check(
      "session_participants_name_chk",
      sql`char_length(btrim(${t.displayName})) between 2 and 40`,
    ),
    ...branchPolicies("session_participants"),
    ...platformReadPolicies("session_participants"),
  ],
);

export const ORDER_STATUSES = [
  "pending_confirmation",
  "confirmed",
  "in_preparation",
  "ready",
  "served",
  "settled",
  "rejected",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const orders = pgTable(
  "orders",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    tableSessionId: uuid("table_session_id").notNull(),
    tableId: uuid("table_id").notNull(),
    participantId: uuid("participant_id").notNull(),
    /** Short number said out loud: per outlet and business day (HLD_4.7.3). */
    orderNumber: integer("order_number").notNull(),
    /**
     * The small number a counter guest is called by: 1 to 999, counting up each business day and wrapping to 1. Only walk-up and
     * takeaway orders have one. It is free again once the order is collected (counter-service.md D4, D5).
     */
    tokenNumber: integer("token_number"),
    businessDate: date("business_date", { mode: "string" }).notNull(),
    status: text("status").notNull(),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    rejectedReason: text("rejected_reason"),
    /** What was in force when the order was created. Changing a setting later never reroutes an order (Tech_5.1.3). */
    confirmationRequired: boolean("confirmation_required").notNull(),
    confirmationTimeoutMinutes: integer("confirmation_timeout_minutes").notNull(),
    pricesIncludeTax: boolean("prices_include_tax").notNull(),
    serviceChargeBps: integer("service_charge_bps").notNull().default(0),
    serviceChargeTaxable: boolean("service_charge_taxable").notNull().default(false),
    subtotalPaise: paise("subtotal_paise").notNull(),
    serviceChargePaise: paise("service_charge_paise").notNull(),
    taxPaise: paise("tax_paise").notNull(),
    roundOffPaise: paise("round_off_paise").notNull(),
    totalPaise: paise("total_paise").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    isTest: isTestColumn(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    unique("orders_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "orders_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "orders_session_org_fk",
      columns: [t.tableSessionId, t.organizationId],
      foreignColumns: [tableSessions.id, tableSessions.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "orders_participant_org_fk",
      columns: [t.participantId, t.organizationId],
      foreignColumns: [sessionParticipants.id, sessionParticipants.organizationId],
    }),
    uniqueIndex("orders_number_uq").on(t.branchId, t.businessDate, t.orderNumber),
    // No two orders being made or waiting to be collected share a token, whichever day they were placed.
    uniqueIndex("orders_token_active_uq")
      .on(t.branchId, t.tokenNumber)
      .where(
        sql`${t.tokenNumber} is not null and ${t.status} in ('pending_confirmation', 'confirmed', 'in_preparation', 'ready')`,
      ),
    check("orders_token_chk", sql`${t.tokenNumber} is null or ${t.tokenNumber} between 1 and 999`),
    // A retried submission finds the order it already made (Tech_4.7.4).
    uniqueIndex("orders_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    index("orders_session_idx").on(t.tableSessionId, t.placedAt),
    index("orders_branch_status_idx").on(t.branchId, t.status, t.placedAt),
    check(
      "orders_status_chk",
      sql`${t.status} in ('pending_confirmation', 'confirmed', 'in_preparation', 'ready', 'served', 'settled', 'rejected', 'cancelled')`,
    ),
    check(
      "orders_money_chk",
      sql`${t.subtotalPaise} >= 0 and ${t.serviceChargePaise} >= 0 and ${t.taxPaise} >= 0 and ${t.totalPaise} >= 0`,
    ),
    ...branchPolicies("orders"),
    ...platformReadPolicies("orders"),
  ],
);

/**
 * What was ordered, as it was ordered (HLD_3.6.2). Item and variant ids are kept for reporting but carry no foreign
 * key: deleting a dish later must never touch an order.
 */
export const orderLines = pgTable(
  "order_lines",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    orderId: uuid("order_id").notNull(),
    lineNo: integer("line_no").notNull(),
    itemId: uuid("item_id"),
    itemName: text("item_name").notNull(),
    variantId: uuid("variant_id"),
    variantName: text("variant_name").notNull(),
    dietaryMark: text("dietary_mark").notNull(),
    stationKey: text("station_key").notNull(),
    /** The dish's preparation minutes when it was ordered (issue #78). Null for the dish with none, and for orders from before this existed. */
    prepMinutes: integer("prep_minutes"),
    unitPricePaise: paise("unit_price_paise").notNull(),
    modifiers: jsonb("modifiers")
      .$type<{ id: string; name: string; pricePaise: number }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    unitTotalPaise: paise("unit_total_paise").notNull(),
    quantity: integer("quantity").notNull(),
    note: text("note"),
    lineAmountPaise: paise("line_amount_paise").notNull(),
    taxRateBps: integer("tax_rate_bps").notNull(),
    taxPaise: paise("tax_paise").notNull(),
    taxIncluded: boolean("tax_included").notNull(),
    serviceChargeSharePaise: paise("service_charge_share_paise").notNull().default(0),
  },
  (t) => [
    foreignKey({
      name: "order_lines_order_org_fk",
      columns: [t.orderId, t.organizationId],
      foreignColumns: [orders.id, orders.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("order_lines_order_line_uq").on(t.orderId, t.lineNo),
    check("order_lines_qty_chk", sql`${t.quantity} between 1 and 100`),
    ...branchPolicies("order_lines"),
    ...platformReadPolicies("order_lines"),
  ],
);

/** Append-only history of every status change, with who did it (Tech_5.1.1). */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    orderId: uuid("order_id").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    /** `customer`, `staff` or `system`. */
    actorType: text("actor_type").notNull(),
    /** A person id, or a name such as `auto_accept` for the system. */
    actorId: text("actor_id"),
    reason: text("reason"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "order_status_history_order_org_fk",
      columns: [t.orderId, t.organizationId],
      foreignColumns: [orders.id, orders.organizationId],
    }).onDelete("cascade"),
    index("order_status_history_order_idx").on(t.orderId, t.occurredAt),
    // Append-only for the runtime role: read and add, never edit or remove.
    pgPolicy("order_status_history_read", {
      for: "select",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("order_status_history_insert", {
      for: "insert",
      to: kalevaApp,
      withCheck: sql`organization_id = ${currentOrg}`,
    }),
    ...platformReadPolicies("order_status_history"),
  ],
);

export const TICKET_STATUSES = ["queued", "accepted", "preparing", "ready", "cancelled"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/**
 * Preparation tickets (Tech_5.3.1). One ticket per station for an order.
 */
export const preparationTickets = pgTable(
  "preparation_tickets",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** Nullable if unrouted (Tech_5.3.2 exception queue). */
    stationId: uuid("station_id"),
    stationKey: text("station_key").notNull(),
    status: text("status").notNull().default("queued"),
    orderNumber: integer("order_number").notNull(),
    tableId: uuid("table_id").notNull(),
    isTest: isTestColumn(),
    isWaste: boolean("is_waste").notNull().default(false),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    preparingAt: timestamp("preparing_at", { withTimezone: true }),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    servedAt: timestamp("served_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledReason: text("cancelled_reason"),
    /** Set when the kitchen took a ready ticket back (issue #79). Cleared when the ticket is ready again. */
    recalledAt: timestamp("recalled_at", { withTimezone: true }),
    recallReason: text("recall_reason"),
    ...timestamps(),
  },
  (t) => [
    unique("preparation_tickets_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "prep_tickets_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "prep_tickets_order_org_fk",
      columns: [t.orderId, t.organizationId],
      foreignColumns: [orders.id, orders.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "prep_tickets_table_org_fk",
      columns: [t.tableId, t.organizationId],
      foreignColumns: [tables.id, tables.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "prep_tickets_station_org_fk",
      columns: [t.stationId, t.organizationId],
      foreignColumns: [stations.id, stations.organizationId],
    }).onDelete("set null"),
    uniqueIndex("prep_tickets_order_station_uq")
      .on(t.orderId, t.stationId)
      .where(sql`${t.stationId} is not null`),
    index("prep_tickets_branch_status_idx").on(t.branchId, t.status, t.createdAt),
    index("prep_tickets_station_status_idx").on(t.stationId, t.status, t.createdAt),
    check(
      "prep_tickets_status_chk",
      sql`${t.status} in ('queued', 'accepted', 'preparing', 'ready', 'cancelled')`,
    ),
    ...branchPolicies("preparation_tickets"),
    ...platformReadPolicies("preparation_tickets"),
  ],
);

/**
 * Line items on a preparation ticket (Tech_5.3.1).
 */
export const ticketItems = pgTable(
  "ticket_items",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    ticketId: uuid("ticket_id").notNull(),
    orderLineId: uuid("order_line_id").notNull(),
    itemName: text("item_name").notNull(),
    variantName: text("variant_name").notNull(),
    dietaryMark: text("dietary_mark").notNull(),
    stationKey: text("station_key").notNull(),
    quantity: integer("quantity").notNull(),
    modifiers: jsonb("modifiers")
      .$type<{ id: string; name: string; pricePaise: number }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    note: text("note"),
    ...createdAtOnly(),
  },
  (t) => [
    unique("ticket_items_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "ticket_items_ticket_org_fk",
      columns: [t.ticketId, t.organizationId],
      foreignColumns: [preparationTickets.id, preparationTickets.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "ticket_items_line_fk",
      columns: [t.orderLineId],
      foreignColumns: [orderLines.id],
    }).onDelete("cascade"),
    index("ticket_items_ticket_idx").on(t.ticketId),
    ...branchPolicies("ticket_items"),
    ...platformReadPolicies("ticket_items"),
  ],
);

/**
 * Append-only history of every ticket status change (Tech_5.3.1).
 */
export const ticketStatusHistory = pgTable(
  "ticket_status_history",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    ticketId: uuid("ticket_id").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    reason: text("reason"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "ticket_history_ticket_org_fk",
      columns: [t.ticketId, t.organizationId],
      foreignColumns: [preparationTickets.id, preparationTickets.organizationId],
    }).onDelete("cascade"),
    index("ticket_history_ticket_idx").on(t.ticketId, t.occurredAt),
    pgPolicy("ticket_status_history_read", {
      for: "select",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("ticket_status_history_insert", {
      for: "insert",
      to: kalevaApp,
      withCheck: sql`organization_id = ${currentOrg}`,
    }),
    ...platformReadPolicies("ticket_status_history"),
  ],
);

export const TICKET_FLAG_KINDS = ["delay", "cannot_make"] as const;
export type TicketFlagKind = (typeof TICKET_FLAG_KINDS)[number];

/**
 * Things the kitchen says about a ticket without moving it (issue #79): it is running late, with a reason and perhaps a new time, or a
 * dish on it cannot be made, which needs a person to decide. A flag changes nothing on the order by itself. A delay stops counting
 * once the ticket is ready or cancelled; a "cannot make" stays until someone resolves it, or the ticket or order ends.
 */
export const ticketFlags = pgTable(
  "ticket_flags",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    ticketId: uuid("ticket_id").notNull(),
    kind: text("kind").notNull(),
    /** The line that cannot be made, for `cannot_make`. */
    ticketItemId: uuid("ticket_item_id"),
    reason: text("reason").notNull(),
    /** A new estimate the kitchen gave, in minutes, for `delay`. */
    newEstimateMinutes: integer("new_estimate_minutes"),
    /** Whether the dish was also switched to sold out at this outlet, for `cannot_make`. */
    soldOutSet: boolean("sold_out_set").notNull().default(false),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by"),
  },
  (t) => [
    foreignKey({
      name: "ticket_flags_ticket_org_fk",
      columns: [t.ticketId, t.organizationId],
      foreignColumns: [preparationTickets.id, preparationTickets.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "ticket_flags_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    index("ticket_flags_ticket_idx").on(t.ticketId, t.createdAt),
    index("ticket_flags_branch_open_idx").on(t.branchId, t.kind).where(sql`${t.resolvedAt} is null`),
    check("ticket_flags_kind_chk", sql`${t.kind} in ('delay', 'cannot_make')`),
    check("ticket_flags_estimate_chk", sql`${t.newEstimateMinutes} is null or ${t.newEstimateMinutes} between 1 and 600`),
    ...branchPolicies("ticket_flags"),
    ...platformReadPolicies("ticket_flags"),
  ],
);

export const SERVICE_REQUEST_TYPES = ["call_waiter", "request_bill"] as const;
export type ServiceRequestType = (typeof SERVICE_REQUEST_TYPES)[number];
export const SERVICE_REQUEST_STATUSES = ["open", "acknowledged", "done"] as const;
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];

/**
 * Service requests (Tech_5.6.1): waiter calls and bill requests with duplicate folding.
 */
export const serviceRequests = pgTable(
  "service_requests",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    tableSessionId: uuid("table_session_id").notNull(),
    tableId: uuid("table_id").notNull(),
    type: text("type").notNull(),
    status: text("status").notNull().default("open"),
    acknowledgedBy: uuid("acknowledged_by"),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    doneBy: uuid("done_by"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique("service_requests_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "service_requests_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "service_requests_session_org_fk",
      columns: [t.tableSessionId, t.organizationId],
      foreignColumns: [tableSessions.id, tableSessions.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "service_requests_table_org_fk",
      columns: [t.tableId, t.organizationId],
      foreignColumns: [tables.id, tables.organizationId],
    }).onDelete("cascade"),
    uniqueIndex("service_requests_active_uq")
      .on(t.tableSessionId, t.type)
      .where(sql`${t.status} in ('open', 'acknowledged')`),
    index("service_requests_branch_status_idx").on(t.branchId, t.status, t.createdAt),
    check("service_requests_type_chk", sql`${t.type} in ('call_waiter', 'request_bill')`),
    check("service_requests_status_chk", sql`${t.status} in ('open', 'acknowledged', 'done')`),
    ...branchPolicies("service_requests"),
    ...platformReadPolicies("service_requests"),
  ],
);

/**
 * Notifications (Tech_5.6.3): in-app alert history for staff floor screens.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id").notNull(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    readAt: timestamp("read_at", { withTimezone: true }),
    ...createdAtOnly(),
  },
  (t) => [
    unique("notifications_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "notifications_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    index("notifications_branch_idx").on(t.branchId, t.createdAt),
    ...branchPolicies("notifications"),
    ...platformReadPolicies("notifications"),
  ],
);

