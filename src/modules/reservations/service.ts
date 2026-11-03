import { and, asc, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { addDays, formatInZone, localDate, zonedTimeToUtc } from "@/lib/time";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import {
  decryptPhone,
  encryptPhone,
  getOrCreateOpenSession,
  maskPhoneNumber,
  normalizeIndianPhone,
} from "@/modules/orders";
import { tableSessions } from "@/modules/orders/schema";
import { tables } from "@/modules/tables/schema";
import { assertBranchVisible, getBranchDetails } from "@/modules/tenancy";
import {
  DEFAULT_DURATION_MINUTES,
  MANUAL_MOVES,
  MAX_AHEAD_DAYS,
  MAX_DURATION_MINUTES,
  MAX_PAST_MINUTES,
  MIN_DURATION_MINUTES,
  RESERVED_MARK_LEAD_MINUTES,
  SEATABLE,
  endsAtFor,
} from "./rules";
import {
  reservations,
  waitlistEntries,
  type ReservationStatus,
  type WaitlistStatus,
} from "./schema";

/**
 * Bookings and the waitlist (issue #81), entered by staff. A booking may hold a table for a stretch of time and two bookings for one
 * table never overlap: the table row is locked while a booking is written, so two requests at the same moment queue up and the second
 * sees the first. Seating opens a normal table session through the same code a guest's first order uses. Nobody is messaged.
 */

export type ReservationView = {
  id: string;
  branchId: string;
  tableId: string | null;
  tableLabel: string | null;
  guestName: string;
  /** Masked unless the person may see full phone numbers. */
  phone: string;
  partySize: number;
  startsAt: string;
  endsAt: string;
  status: ReservationStatus;
  notes: string | null;
  seatedSessionId: string | null;
};

export type WaitlistView = {
  id: string;
  branchId: string;
  guestName: string;
  phone: string;
  partySize: number;
  quotedWaitMinutes: number | null;
  status: WaitlistStatus;
  waitingMinutes: number;
  createdAt: string;
};

/** A table the floor should mark as reserved. */
export type ReservedTableView = {
  tableId: string;
  reservationId: string;
  guestName: string;
  partySize: number;
  startsAt: string;
  status: ReservationStatus;
};

const NAME_ERROR = "Enter the guest's name, 2 to 60 characters.";
const PHONE_ERROR = "Enter a 10-digit mobile number.";

const nameField = z
  .string()
  .trim()
  .min(2, NAME_ERROR)
  .max(60, NAME_ERROR)
  .refine((v) => !/[<>\u0000-\u001F]/.test(v), NAME_ERROR);
const phoneField = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const phone = normalizeIndianPhone(v);
    if (!phone) ctx.addIssue({ code: "custom", message: PHONE_ERROR });
    return phone ?? "";
  });
const partyField = z.coerce.number().int("Enter how many people.").min(1, "Enter how many people.").max(100, "Enter how many people.");

export const bookingSchema = z.object({
  guestName: nameField,
  phone: phoneField,
  partySize: partyField,
  /** The outlet's own date (YYYY-MM-DD) and clock time (HH:MM). */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time."),
  durationMinutes: z.coerce
    .number()
    .int()
    .min(MIN_DURATION_MINUTES, `A booking lasts at least ${MIN_DURATION_MINUTES} minutes.`)
    .max(MAX_DURATION_MINUTES, `A booking lasts at most ${MAX_DURATION_MINUTES} minutes.`)
    .default(DEFAULT_DURATION_MINUTES),
  tableId: z.string().uuid().nullish(),
  notes: z.string().trim().max(300, "Keep the note under 300 characters.").nullish(),
});
export type BookingInput = z.input<typeof bookingSchema>;

/** An edit may leave the phone blank, which keeps the number already saved. */
const changeSchema = bookingSchema.extend({ phone: z.union([phoneField, z.literal("")]) });

export const waitlistSchema = z.object({
  guestName: nameField,
  phone: phoneField,
  partySize: partyField,
  quotedWaitMinutes: z.coerce.number().int().min(0).max(600, "Use 0 to 600 minutes.").nullish(),
});
export type WaitlistInput = z.input<typeof waitlistSchema>;

function parseOrThrow<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      (fields[key] ??= []).push(issue.message);
    }
    throw AppError.validation(parsed.error.issues[0]?.message ?? "Check the details and try again.", fields);
  }
  return parsed.data;
}

function needView(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "reservations.view", { branchId })) {
    throw AppError.forbidden("You do not have permission to see reservations.");
  }
}

function needManage(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "reservations.manage", { branchId })) {
    throw AppError.forbidden("You do not have permission to manage reservations.");
  }
}

async function zoneOf(tx: Tx, branchId: string): Promise<string> {
  await assertBranchVisible(tx, branchId);
  const details = await getBranchDetails(tx, branchId);
  if (!details) throw AppError.notFound("We could not find that outlet.");
  return details.timezone;
}

function showPhone(ctx: TenantContext, branchId: string, encrypted: string): string {
  const full = decryptPhone(encrypted);
  return can(ctx, "customers.view_full_phone", { branchId }) ? full : maskPhoneNumber(full);
}

function clockText(at: Date, zone: string): string {
  return formatInZone(at, zone, { hour: "numeric", minute: "2-digit" });
}

/** Locks one real table of the outlet and returns it. Refuses a table of another outlet, a counter row or a disabled table. */
async function lockTable(tx: Tx, branchId: string, tableId: string) {
  requireUuid(tableId, "table");
  const [table] = await tx.select().from(tables).where(eq(tables.id, tableId)).for("update").limit(1);
  if (!table || table.branchId !== branchId || table.kind !== "table") {
    throw AppError.validation("Choose a table at this outlet.", { tableId: ["Choose a table at this outlet."] });
  }
  if (table.status !== "enabled") {
    throw AppError.rule("That table is switched off, so it cannot be booked.");
  }
  return table;
}

/** Refuses a booking that overlaps another one holding the same table. Call it after locking the table row. */
async function assertNoClash(
  tx: Tx,
  zone: string,
  tableId: string,
  range: { startsAt: Date; endsAt: Date },
  exceptId?: string,
): Promise<void> {
  const clashes = await tx
    .select({ id: reservations.id, startsAt: reservations.startsAt, endsAt: reservations.endsAt, guestName: reservations.guestName })
    .from(reservations)
    .where(
      and(
        eq(reservations.tableId, tableId),
        inArray(reservations.status, ["booked", "arrived", "seated"]),
        lt(reservations.startsAt, range.endsAt),
        gt(reservations.endsAt, range.startsAt),
        exceptId ? ne(reservations.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  const clash = clashes[0];
  if (clash) {
    throw AppError.conflict(
      `That table is already booked from ${clockText(clash.startsAt, zone)} to ${clockText(clash.endsAt, zone)}.`,
      { reason: "table_booked" },
    );
  }
}

function rangeFrom(input: { date: string; time: string; durationMinutes: number }, zone: string, now: Date) {
  const startsAt = zonedTimeToUtc(input.date, input.time, zone);
  if (Number.isNaN(startsAt.getTime())) throw AppError.validation("Choose a date and time.", { date: ["Choose a date and time."] });
  if (startsAt.getTime() < now.getTime() - MAX_PAST_MINUTES * 60_000) {
    throw AppError.validation("Choose a time that has not passed.", { time: ["Choose a time that has not passed."] });
  }
  if (startsAt.getTime() > now.getTime() + MAX_AHEAD_DAYS * 86_400_000) {
    throw AppError.validation("Bookings can be taken up to four months ahead.", { date: ["Choose a nearer date."] });
  }
  return { startsAt, endsAt: endsAtFor(startsAt, input.durationMinutes) };
}

async function tableLabels(tx: Tx, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await tx.select({ id: tables.id, label: tables.label }).from(tables).where(inArray(tables.id, unique));
  return new Map(rows.map((r) => [r.id, r.label]));
}

function toView(ctx: TenantContext, row: typeof reservations.$inferSelect, labels: Map<string, string>): ReservationView {
  return {
    id: row.id,
    branchId: row.branchId,
    tableId: row.tableId,
    tableLabel: row.tableId ? (labels.get(row.tableId) ?? null) : null,
    guestName: row.guestName,
    phone: showPhone(ctx, row.branchId, row.phone),
    partySize: row.partySize,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status as ReservationStatus,
    notes: row.notes,
    seatedSessionId: row.seatedSessionId,
  };
}

async function viewOf(tx: Tx, ctx: TenantContext, row: typeof reservations.$inferSelect): Promise<ReservationView> {
  return toView(ctx, row, await tableLabels(tx, row.tableId ? [row.tableId] : []));
}

/** A booking, found and locked, in an outlet the caller may manage. */
async function bookingForManage(tx: Tx, ctx: TenantContext, id: string) {
  requireUuid(id, "booking");
  const [row] = await tx.select().from(reservations).where(eq(reservations.id, id)).for("update").limit(1);
  if (!row) throw AppError.notFound("We could not find that booking.");
  await assertBranchVisible(tx, row.branchId);
  needManage(ctx, row.branchId);
  return row;
}

/** Bookings that start on one day (the outlet's own date, today by default), earliest first. */
export const listReservations = defineService(
  "reservations.listReservations",
  async (ctx: TenantContext, branchId: string, date?: string): Promise<ReservationView[]> => {
    requireUuid(branchId, "outlet");
    needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      const zone = await zoneOf(tx, branchId);
      const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : localDate(new Date(), zone);
      const from = zonedTimeToUtc(day, "00:00", zone);
      const to = zonedTimeToUtc(addDays(day, 1), "00:00", zone);
      const rows = await tx
        .select()
        .from(reservations)
        .where(and(eq(reservations.branchId, branchId), gt(reservations.startsAt, new Date(from.getTime() - 1)), lt(reservations.startsAt, to)))
        .orderBy(asc(reservations.startsAt));
      const labels = await tableLabels(tx, rows.flatMap((r) => (r.tableId ? [r.tableId] : [])));
      return rows.map((r) => toView(ctx, r, labels));
    });
  },
);

export const createReservation = defineService(
  "reservations.createReservation",
  async (ctx: TenantContext, branchId: string, input: BookingInput): Promise<ReservationView> => {
    requireUuid(branchId, "outlet");
    needManage(ctx, branchId);
    const data = parseOrThrow(bookingSchema, input);
    return forTenant(ctx, async (tx) => {
      const zone = await zoneOf(tx, branchId);
      const range = rangeFrom(data, zone, new Date());
      if (data.tableId) {
        const table = await lockTable(tx, branchId, data.tableId);
        if (data.partySize > table.seats) {
          throw AppError.rule(`${table.label} seats ${table.seats}. Choose a bigger table or a smaller party.`);
        }
        await assertNoClash(tx, zone, table.id, range);
      }
      const [row] = await tx
        .insert(reservations)
        .values({
          organizationId: ctx.orgId,
          branchId,
          tableId: data.tableId ?? null,
          guestName: data.guestName,
          phone: encryptPhone(data.phone),
          phoneLast4: data.phone.slice(-4),
          partySize: data.partySize,
          startsAt: range.startsAt,
          endsAt: range.endsAt,
          notes: data.notes || null,
          createdBy: ctx.userId,
        })
        .returning();
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "reservation.created",
        entity: { type: "reservation", id: row.id, name: row.guestName },
        after: { partySize: row.partySize, startsAt: row.startsAt.toISOString(), tableId: row.tableId },
        requestId: ctx.requestId ?? null,
      });
      return viewOf(tx, ctx, row);
    });
  },
);

export const updateReservation = defineService(
  "reservations.updateReservation",
  async (ctx: TenantContext, id: string, input: BookingInput): Promise<ReservationView> => {
    const data = parseOrThrow(changeSchema, input);
    return forTenant(ctx, async (tx) => {
      const before = await bookingForManage(tx, ctx, id);
      if (before.status !== "booked" && before.status !== "arrived") {
        throw AppError.rule("Only a booking that has not been seated or closed can be changed.");
      }
      const zone = await zoneOf(tx, before.branchId);
      const range = rangeFrom(data, zone, new Date());
      if (data.tableId) {
        const table = await lockTable(tx, before.branchId, data.tableId);
        if (data.partySize > table.seats) {
          throw AppError.rule(`${table.label} seats ${table.seats}. Choose a bigger table or a smaller party.`);
        }
        await assertNoClash(tx, zone, table.id, range, before.id);
      }
      const [row] = await tx
        .update(reservations)
        .set({
          tableId: data.tableId ?? null,
          guestName: data.guestName,
          phone: data.phone ? encryptPhone(data.phone) : before.phone,
          phoneLast4: data.phone ? data.phone.slice(-4) : before.phoneLast4,
          partySize: data.partySize,
          startsAt: range.startsAt,
          endsAt: range.endsAt,
          notes: data.notes || null,
        })
        .where(eq(reservations.id, before.id))
        .returning();
      if (!row) throw new Error("Update returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: before.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "reservation.updated",
        entity: { type: "reservation", id: row.id, name: row.guestName },
        before: { partySize: before.partySize, startsAt: before.startsAt.toISOString(), tableId: before.tableId },
        after: { partySize: row.partySize, startsAt: row.startsAt.toISOString(), tableId: row.tableId },
        requestId: ctx.requestId ?? null,
      });
      return viewOf(tx, ctx, row);
    });
  },
);

/** Arrived, cancelled, no-show or completed. Seating has its own service, because it opens a table session. */
export const setReservationStatus = defineService(
  "reservations.setReservationStatus",
  async (ctx: TenantContext, id: string, to: ReservationStatus): Promise<ReservationView> => {
    return forTenant(ctx, async (tx) => {
      const before = await bookingForManage(tx, ctx, id);
      if (!MANUAL_MOVES[before.status as ReservationStatus].includes(to)) {
        throw AppError.rule("That change is not possible for this booking.");
      }
      const [row] = await tx.update(reservations).set({ status: to }).where(eq(reservations.id, before.id)).returning();
      if (!row) throw new Error("Update returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: before.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "reservation.status_changed",
        entity: { type: "reservation", id: row.id, name: row.guestName },
        before: { status: before.status },
        after: { status: to },
        requestId: ctx.requestId ?? null,
      });
      return viewOf(tx, ctx, row);
    });
  },
);

/** Refuses a table that has a live session. */
async function assertTableFree(tx: Tx, tableId: string): Promise<void> {
  const [live] = await tx
    .select({ id: tableSessions.id })
    .from(tableSessions)
    .where(and(eq(tableSessions.tableId, tableId), ne(tableSessions.status, "closed"), eq(tableSessions.solo, false)))
    .limit(1);
  if (live) throw AppError.rule("That table is in use right now. Choose a free table.");
}

/** Opens a table session on a free table, with the same code a guest's first order uses. */
async function openSessionOn(tx: Tx, ctx: TenantContext, branchId: string, tableId: string): Promise<string> {
  const session = await getOrCreateOpenSession(tx, {
    organizationId: ctx.orgId,
    branchId,
    tableId,
    isTest: false,
  });
  return session.id;
}

/** Seats a booking now: opens a table session on the chosen table (the booked one by default) and marks the booking seated. */
export const seatReservation = defineService(
  "reservations.seatReservation",
  async (ctx: TenantContext, id: string, tableId?: string | null): Promise<ReservationView> => {
    return forTenant(ctx, async (tx) => {
      const before = await bookingForManage(tx, ctx, id);
      if (!SEATABLE.includes(before.status as ReservationStatus)) {
        throw AppError.rule("Only a booking that has not been seated or closed can be seated.");
      }
      const chosen = tableId || before.tableId;
      if (!chosen) throw AppError.validation("Choose a table to seat them at.", { tableId: ["Choose a table."] });
      const zone = await zoneOf(tx, before.branchId);
      const table = await lockTable(tx, before.branchId, chosen);
      if (before.partySize > table.seats) {
        throw AppError.rule(`${table.label} seats ${table.seats}. Choose a bigger table.`);
      }
      await assertTableFree(tx, table.id);
      // The table is held from now. A booking whose time has come keeps its own range; one seated early or late is re-based to start
      // now, so the table is blocked for the time it is really used. Either way it must not run into another booking for the table.
      const now = new Date();
      const covering = before.startsAt.getTime() <= now.getTime() && now.getTime() < before.endsAt.getTime();
      const length = Math.round((before.endsAt.getTime() - before.startsAt.getTime()) / 60_000);
      const held = covering ? { startsAt: before.startsAt, endsAt: before.endsAt } : { startsAt: now, endsAt: endsAtFor(now, length) };
      await assertNoClash(tx, zone, table.id, held, before.id);
      const sessionId = await openSessionOn(tx, ctx, before.branchId, table.id);
      const [row] = await tx
        .update(reservations)
        .set({ status: "seated", tableId: table.id, seatedSessionId: sessionId, startsAt: held.startsAt, endsAt: held.endsAt })
        .where(eq(reservations.id, before.id))
        .returning();
      if (!row) throw new Error("Update returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: before.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "reservation.seated",
        entity: { type: "reservation", id: row.id, name: row.guestName },
        before: { status: before.status, tableId: before.tableId },
        after: { status: "seated", tableId: table.id, sessionId },
        requestId: ctx.requestId ?? null,
      });
      return viewOf(tx, ctx, row);
    });
  },
);

/** Tables the floor should mark as reserved: a booking that starts within half an hour, or has started and not ended. */
export const listReservedTables = defineService(
  "reservations.listReservedTables",
  async (ctx: TenantContext, branchId: string): Promise<ReservedTableView[]> => {
    requireUuid(branchId, "outlet");
    needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const now = new Date();
      const rows = await tx
        .select()
        .from(reservations)
        .where(
          and(
            eq(reservations.branchId, branchId),
            inArray(reservations.status, ["booked", "arrived"]),
            lt(reservations.startsAt, new Date(now.getTime() + RESERVED_MARK_LEAD_MINUTES * 60_000)),
            gt(reservations.endsAt, now),
          ),
        )
        .orderBy(asc(reservations.startsAt));
      return rows.flatMap((r): ReservedTableView[] =>
        r.tableId
          ? [
              {
                tableId: r.tableId,
                reservationId: r.id,
                guestName: r.guestName,
                partySize: r.partySize,
                startsAt: r.startsAt.toISOString(),
                status: r.status as ReservationStatus,
              },
            ]
          : [],
      );
    });
  },
);

/* ---------- Waitlist ---------- */

function waitlistView(ctx: TenantContext, row: typeof waitlistEntries.$inferSelect, now: Date): WaitlistView {
  return {
    id: row.id,
    branchId: row.branchId,
    guestName: row.guestName,
    phone: showPhone(ctx, row.branchId, row.phone),
    partySize: row.partySize,
    quotedWaitMinutes: row.quotedWaitMinutes,
    status: row.status as WaitlistStatus,
    waitingMinutes: Math.max(0, Math.floor((now.getTime() - row.createdAt.getTime()) / 60_000)),
    createdAt: row.createdAt.toISOString(),
  };
}

/** Parties still waiting, longest wait first. */
export const listWaitlist = defineService(
  "reservations.listWaitlist",
  async (ctx: TenantContext, branchId: string): Promise<WaitlistView[]> => {
    requireUuid(branchId, "outlet");
    needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select()
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.branchId, branchId), eq(waitlistEntries.status, "waiting")))
        .orderBy(asc(waitlistEntries.createdAt));
      const now = new Date();
      return rows.map((r) => waitlistView(ctx, r, now));
    });
  },
);

export const addWaitlistEntry = defineService(
  "reservations.addWaitlistEntry",
  async (ctx: TenantContext, branchId: string, input: WaitlistInput): Promise<WaitlistView> => {
    requireUuid(branchId, "outlet");
    needManage(ctx, branchId);
    const data = parseOrThrow(waitlistSchema, input);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [row] = await tx
        .insert(waitlistEntries)
        .values({
          organizationId: ctx.orgId,
          branchId,
          guestName: data.guestName,
          phone: encryptPhone(data.phone),
          phoneLast4: data.phone.slice(-4),
          partySize: data.partySize,
          quotedWaitMinutes: data.quotedWaitMinutes ?? null,
          createdBy: ctx.userId,
        })
        .returning();
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "waitlist.added",
        entity: { type: "waitlist_entry", id: row.id, name: row.guestName },
        after: { partySize: row.partySize, quotedWaitMinutes: row.quotedWaitMinutes },
        requestId: ctx.requestId ?? null,
      });
      return waitlistView(ctx, row, new Date());
    });
  },
);

export const seatWaitlistEntry = defineService(
  "reservations.seatWaitlistEntry",
  async (ctx: TenantContext, id: string, tableId: string): Promise<void> => {
    await forTenant(ctx, async (tx) => {
      requireUuid(id, "waitlist entry");
      const [entry] = await tx.select().from(waitlistEntries).where(eq(waitlistEntries.id, id)).for("update").limit(1);
      if (!entry) throw AppError.notFound("We could not find that waitlist entry.");
      await assertBranchVisible(tx, entry.branchId);
      needManage(ctx, entry.branchId);
      if (entry.status !== "waiting") throw AppError.rule("This party is no longer waiting.");
      const zone = await zoneOf(tx, entry.branchId);
      const table = await lockTable(tx, entry.branchId, tableId);
      if (entry.partySize > table.seats) {
        throw AppError.rule(`${table.label} seats ${table.seats}. Choose a bigger table.`);
      }
      await assertTableFree(tx, table.id);
      const now = new Date();
      await assertNoClash(tx, zone, table.id, { startsAt: now, endsAt: endsAtFor(now, DEFAULT_DURATION_MINUTES) });
      const sessionId = await openSessionOn(tx, ctx, entry.branchId, table.id);
      await tx
        .update(waitlistEntries)
        .set({ status: "seated", seatedSessionId: sessionId, resolvedAt: now })
        .where(eq(waitlistEntries.id, entry.id));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: entry.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "waitlist.seated",
        entity: { type: "waitlist_entry", id: entry.id, name: entry.guestName },
        after: { tableId: table.id, sessionId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const markWaitlistLeft = defineService(
  "reservations.markWaitlistLeft",
  async (ctx: TenantContext, id: string): Promise<void> => {
    await forTenant(ctx, async (tx) => {
      requireUuid(id, "waitlist entry");
      const [entry] = await tx.select().from(waitlistEntries).where(eq(waitlistEntries.id, id)).for("update").limit(1);
      if (!entry) throw AppError.notFound("We could not find that waitlist entry.");
      await assertBranchVisible(tx, entry.branchId);
      needManage(ctx, entry.branchId);
      if (entry.status !== "waiting") return;
      await tx.update(waitlistEntries).set({ status: "left", resolvedAt: new Date() }).where(eq(waitlistEntries.id, entry.id));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: entry.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "waitlist.left",
        entity: { type: "waitlist_entry", id: entry.id, name: entry.guestName },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

