import { and, desc, eq, inArray, isNull, min } from "drizzle-orm";
import { forVerifiedTable } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { issueReceiptToken } from "@/modules/billing";
import { bills } from "@/modules/billing/schema";
import { isParticipantToken, participantTokenHash } from "./participants";
import {
  orderLines,
  orderStatusHistory,
  orders,
  preparationTickets,
  ticketFlags,
  sessionParticipants,
  tableSessions,
  type SessionStatus,
} from "./schema";
import type { TableContext } from "./table-context";
import { toOrderView, type OrderView } from "./views";

/**
 * What a customer sees of their table (Tech_4.8.1, HLD_4.8.1): every order in the table's session, with other people shown by
 * name only. The participant token decides which session; a token from another table finds nothing, so nobody can look at
 * another table's orders by changing an identifier.
 */
export type SessionTracking = {
  /** `none` until the person has placed an order at this table. */
  state: "none" | SessionStatus;
  participantName: string | null;
  /** How many people at the table have ordered, for the "2 people ordering" line (UX_4.6.1). */
  peopleOrdering: number;
  orders: OrderView[];
  closedAt: string | null;
  /** The expiring receipt page of a settled table, for the thank-you screen (UX_4.8.7). `null` while the table is live or unpaid. */
  receiptPath: string | null;
};

const EMPTY: SessionTracking = {
  state: "none",
  participantName: null,
  peopleOrdering: 0,
  orders: [],
  closedAt: null,
  receiptPath: null,
};

/** A settled table stays visible to its guests for a while so they can see the thank-you and their receipt. */
const CLOSED_VISIBLE_MS = 12 * 60 * 60 * 1000;

export const getSessionTracking = defineService(
  "orders.getSessionTracking",
  async (table: TableContext, participantToken: string | null): Promise<SessionTracking> => {
    if (!participantToken || !isParticipantToken(participantToken)) return EMPTY;
    return forVerifiedTable(table.organizationId, table.branchId, async (tx) => {
      const [me] = await tx
        .select({
          id: sessionParticipants.id,
          name: sessionParticipants.displayName,
          sessionId: tableSessions.id,
          status: tableSessions.status,
          closedAt: tableSessions.closedAt,
        })
        .from(sessionParticipants)
        .innerJoin(tableSessions, eq(tableSessions.id, sessionParticipants.tableSessionId))
        .where(
          and(
            eq(sessionParticipants.deviceTokenHash, participantTokenHash(participantToken)),
            eq(tableSessions.tableId, table.tableId),
          ),
        )
        .orderBy(desc(tableSessions.openedAt))
        .limit(1);
      if (!me) return EMPTY;
      if (
        me.status === "closed" &&
        (!me.closedAt || Date.now() - me.closedAt.getTime() > CLOSED_VISIBLE_MS)
      )
        return EMPTY;

      const rows = await tx
        .select()
        .from(orders)
        .where(eq(orders.tableSessionId, me.sessionId))
        .orderBy(desc(orders.placedAt))
        .limit(100);
      const lines =
        rows.length > 0
          ? await tx
              .select()
              .from(orderLines)
              .where(
                inArray(
                  orderLines.orderId,
                  rows.map((r) => r.id),
                ),
              )
          : [];
      // When each order was confirmed, which the guest's "usually ready in about N minutes" is counted from (issue #78).
      const confirmed =
        rows.length > 0
          ? await tx
              .select({ orderId: orderStatusHistory.orderId, at: min(orderStatusHistory.occurredAt) })
              .from(orderStatusHistory)
              .where(
                and(
                  inArray(
                    orderStatusHistory.orderId,
                    rows.map((r) => r.id),
                  ),
                  eq(orderStatusHistory.toStatus, "confirmed"),
                ),
              )
              .groupBy(orderStatusHistory.orderId)
          : [];
      const confirmedAt = new Map(confirmed.map((c) => [c.orderId, c.at]));
      // Orders the kitchen says are running late, for "Taking a little longer than usual" (issue #79).
      const delayedRows =
        rows.length > 0
          ? await tx
              .select({ orderId: preparationTickets.orderId })
              .from(ticketFlags)
              .innerJoin(preparationTickets, eq(preparationTickets.id, ticketFlags.ticketId))
              .where(
                and(
                  inArray(
                    preparationTickets.orderId,
                    rows.map((r) => r.id),
                  ),
                  eq(ticketFlags.kind, "delay"),
                  isNull(ticketFlags.resolvedAt),
                  inArray(preparationTickets.status, ["queued", "accepted", "preparing"]),
                ),
              )
          : [];
      const delayedOrders = new Set(delayedRows.map((d) => d.orderId));
      const people = await tx
        .select({ id: sessionParticipants.id, name: sessionParticipants.displayName })
        .from(sessionParticipants)
        .where(eq(sessionParticipants.tableSessionId, me.sessionId));
      const names = new Map(people.map((p) => [p.id, p.name]));
      let receiptPath: string | null = null;
      if (me.status === "closed") {
        const [bill] = await tx
          .select({ id: bills.id })
          .from(bills)
          .where(and(eq(bills.tableSessionId, me.sessionId), eq(bills.status, "paid")))
          .orderBy(desc(bills.createdAt))
          .limit(1);
        if (bill) {
          receiptPath = `/r/${issueReceiptToken(bill.id, table.branchId, table.organizationId)}`;
        }
      }
      return {
        state: me.status as SessionStatus,
        participantName: me.name,
        peopleOrdering: new Set(rows.map((r) => r.participantId)).size,
        orders: rows.map((r) =>
          toOrderView(
            r,
            lines.filter((l) => l.orderId === r.id),
            { name: names.get(r.participantId) ?? "Guest", mine: r.participantId === me.id },
            confirmedAt.get(r.id) ?? null,
            delayedOrders.has(r.id),
          ),
        ),
        closedAt: me.closedAt ? me.closedAt.toISOString() : null,
        receiptPath,
      };
    });
  },
);
