import { assertPosAllowed } from "@/modules/subscriptions";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { participantTokenHash } from "./participants";
import { sessionParticipants, tableSessions, type SessionStatus } from "./schema";
import { organizations } from "@/modules/tenancy/schema";
import { clearNeedsCleaningTx } from "@/modules/tables/cleaning";

/**
 * Table sessions (Tech_4.6). A table has no session until its first order. The database allows at most one session that is
 * not closed per table, so two phones ordering at the same moment end up in the same session.
 */
export type LiveSession = { id: string; status: SessionStatus; created: boolean; isTest: boolean };

/** Checks that apply whenever a new session starts, shared by tables and by walk-up and takeaway orders. */
async function assertNewSessionAllowedFor(tx: Tx, organizationId: string, branchId: string): Promise<void> {
  const [org] = await tx
    .select({ status: organizations.status })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  if (org?.status === "suspended") {
    throw AppError.rule(
      "Online ordering is paused for this restaurant. Active tables can still be served and billed. Contact management to resume ordering.",
      { details: { reason: "restaurant_suspended" } },
    );
  }
  // Once the outlet's payment window has closed, no new table starts a session (PRD section 6.3). A session that is
  // already open is never stopped, so no money is stranded.
  await assertPosAllowed(tx, organizationId, branchId);
}

/**
 * A session of its own for one walk-up or takeaway order. Unlike a table's session it is never joined by anyone else, so
 * strangers never share a bill.
 */
export async function openSoloSession(
  tx: Tx,
  at: { organizationId: string; branchId: string; tableId: string; isTest: boolean },
): Promise<LiveSession> {
  const [created] = await tx
    .insert(tableSessions)
    .values({
      organizationId: at.organizationId,
      branchId: at.branchId,
      tableId: at.tableId,
      isTest: at.isTest,
      solo: true,
    })
    .returning({ id: tableSessions.id, status: tableSessions.status, isTest: tableSessions.isTest });
  if (!created) throw new Error("Session insert returned no row");
  await assertNewSessionAllowedFor(tx, at.organizationId, at.branchId);
  return {
    id: created.id,
    status: created.status as SessionStatus,
    created: true,
    isTest: created.isTest,
  };
}

export async function getOrCreateOpenSession(
  tx: Tx,
  at: { organizationId: string; branchId: string; tableId: string; isTest: boolean },
): Promise<LiveSession> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const inserted = await tx
      .insert(tableSessions)
      .values({
        organizationId: at.organizationId,
        branchId: at.branchId,
        tableId: at.tableId,
        isTest: at.isTest,
      })
      // The partial unique index "one live session per table": a second creator joins instead of failing.
      .onConflictDoNothing({
        target: tableSessions.tableId,
        where: sql`${tableSessions.status} <> 'closed' and not ${tableSessions.solo}`,
      })
      .returning({
        id: tableSessions.id,
        status: tableSessions.status,
        isTest: tableSessions.isTest,
      });
    const created = inserted[0];
    if (created) {
      // A guest ordered, so the table was clearly usable: it no longer needs cleaning (issue #80).
      await clearNeedsCleaningTx(tx, at.tableId);
      await assertNewSessionAllowedFor(tx, at.organizationId, at.branchId);
      return {
        id: created.id,
        status: created.status as SessionStatus,
        created: true,
        isTest: created.isTest,
      };
    }

    const [live] = await tx
      .select({ id: tableSessions.id, status: tableSessions.status, isTest: tableSessions.isTest })
      .from(tableSessions)
      .where(
        and(
          eq(tableSessions.tableId, at.tableId),
          ne(tableSessions.status, "closed"),
          eq(tableSessions.solo, false),
        ),
      )
      .limit(1);
    if (live)
      return {
        id: live.id,
        status: live.status as SessionStatus,
        created: false,
        isTest: live.isTest,
      };
    // The session we collided with closed in between. Try again from the top.
  }
  throw AppError.conflict("This table is busy right now. Try again in a moment.");
}

/** Join rules (Tech_4.6.3): a session where the bill was requested takes no new orders. */
export function assertAcceptsOrders(status: SessionStatus): void {
  if (status === "bill_requested") {
    throw new AppError(
      "rule_violation",
      "The bill has been requested. Ordering is paused. Ask your server if you want to add something.",
      { details: { reason: "bill_requested" } },
    );
  }
  if (status === "closed") {
    throw AppError.conflict(
      "This table has just been settled. Scan the code again to start a new order.",
    );
  }
}

export type ParticipantInSession = {
  participantId: string;
  displayName: string;
  sessionId: string;
  sessionStatus: SessionStatus;
};

/**
 * The person behind a participant token, for this table's live session only. A token from another table, or from a session
 * that has closed, finds nothing (Tech_4.5.4).
 */
export async function findParticipant(
  tx: Tx,
  tableId: string,
  token: string,
): Promise<ParticipantInSession | null> {
  const [row] = await tx
    .select({
      participantId: sessionParticipants.id,
      displayName: sessionParticipants.displayName,
      sessionId: tableSessions.id,
      sessionStatus: tableSessions.status,
    })
    .from(sessionParticipants)
    .innerJoin(tableSessions, eq(tableSessions.id, sessionParticipants.tableSessionId))
    .where(
      and(
        eq(sessionParticipants.deviceTokenHash, participantTokenHash(token)),
        eq(tableSessions.tableId, tableId),
        ne(tableSessions.status, "closed"),
      ),
    )
    .limit(1);
  return row ? { ...row, sessionStatus: row.sessionStatus as SessionStatus } : null;
}
