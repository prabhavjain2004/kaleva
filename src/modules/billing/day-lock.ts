import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { addDays } from "@/lib/time";
import { dailyCloses } from "@/modules/reports/schema";

/**
 * A closed business day is locked (issue #48). Closing a day stores a snapshot the manager signed off, so a payment or refund
 * that lands on the same date afterwards would make the books disagree with that snapshot. Until an Administrator reopens the
 * day, staff cannot record money on it.
 */

/**
 * Waits for any other payment, refund or close on the same outlet and day. Closing the day and recording money on it take this
 * lock before they look at the day, so a payment cannot slip in between the close reading the figures and writing them.
 */
export async function lockBusinessDay(tx: Tx, branchId: string, businessDate: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`business-day:${branchId}:${businessDate}`}))`);
}

export async function isBusinessDayClosed(tx: Tx, branchId: string, businessDate: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: dailyCloses.status })
    .from(dailyCloses)
    .where(and(eq(dailyCloses.branchId, branchId), eq(dailyCloses.businessDate, businessDate)))
    .limit(1);
  return row?.status === "closed";
}

/** Who is writing the money row: a person at the desk, or the system recording a payment the gateway has already taken. */
export type DayLockActor = { type: "staff" } | { type: "system" };

/**
 * The business date a payment or refund is recorded on. For a person that is the date asked for, unless the day is closed, which
 * is refused. For the system (a verified online payment, where the guest's money has already left their account) the money
 * cannot be refused, so it goes onto the next day that is still open, and `movedFrom` says so for the audit trail.
 */
export async function resolveOpenBusinessDate(
  tx: Tx,
  actor: DayLockActor,
  branchId: string,
  businessDate: string,
  what: "payment" | "refund" | "write-off",
): Promise<{ businessDate: string; movedFrom: string | null }> {
  await lockBusinessDay(tx, branchId, businessDate);
  if (!(await isBusinessDayClosed(tx, branchId, businessDate))) return { businessDate, movedFrom: null };

  if (actor.type === "staff") {
    throw AppError.rule(
      `The business day ${businessDate} is closed. Ask an Administrator to reopen it before recording this ${what}.`,
    );
  }

  let next = businessDate;
  for (let i = 0; i < 366; i++) {
    next = addDays(next, 1);
    await lockBusinessDay(tx, branchId, next);
    if (!(await isBusinessDayClosed(tx, branchId, next))) return { businessDate: next, movedFrom: businessDate };
  }
  throw AppError.rule(`No open business day was found after ${businessDate}.`);
}
