import { and, eq, inArray, ne, not } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { bills, ensureBillTx, writeOffBillTx } from "@/modules/billing";
import { assertBranchVisible } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { compareTableLabels } from "@/modules/tables";
import { markNeedsCleaningTx } from "@/modules/tables/cleaning";
import { areas, tables } from "@/modules/tables/schema";
import { cancelOrderRowsTx } from "./cancellation";
import { SERVICE_POINT_AREA, STAFF_ORDER_NAME } from "./service-point";
import {
  orders,
  preparationTickets,
  serviceRequests,
  sessionParticipants,
  tableSessions,
} from "./schema";
import { transitionOrder } from "./transition";

export type TableBoardItemView = {
  /** A table, or a walk-up or takeaway order that has no table. */
  kind: "table" | "walk_up" | "takeaway";
  /** Who a walk-up or takeaway order is for, when staff typed a name. */
  guestName: string | null;
  tableId: string;
  tableLabel: string;
  seats: number;
  areaId: string | null;
  areaName: string;
  status: "free" | "needs_cleaning" | "ordering" | "bill_requested";
  /** Whole minutes since the table was left needing cleaning, for a table in that state (issue #80). Null otherwise. */
  cleaningMinutes: number | null;
  sessionId: string | null;
  openOrderCount: number;
  oldestOrderMinutes: number | null;
  totalPaise: number;
  hasCallWaiter: boolean;
  hasBillRequest: boolean;
};

/**
 * Live table board for floor staff (Tech_5.8.1, UX_5.8.1).
 * Aggregates by table: session status, open order counts, wait time,
 * bill state, and active service requests.
 */
export const getTableBoard = defineService(
  "orders.getTableBoard",
  async (ctx: TenantContext, branchId: string): Promise<TableBoardItemView[]> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "sessions.view", { branchId }) && !can(ctx, "tables.view", { branchId })) {
        throw AppError.forbidden("You do not have permission to view tables.");
      }

      // Fetch all tables in branch. The hidden walk-up and takeaway rows are not tables; their orders get cards of their own below.
      const branchRows = await tx.select().from(tables).where(eq(tables.branchId, branchId));
      const branchTables = branchRows.filter((t) => t.kind === "table");
      const servicePoints = new Map(branchRows.filter((t) => t.kind !== "table").map((t) => [t.id, t]));
      // Sorted here, not in SQL, so "Table 2" comes before "Table 10".
      branchTables.sort((a, b) => compareTableLabels(a.label, b.label));

      const areaIds = branchTables.map((t) => t.areaId).filter((id): id is string => Boolean(id));
      const areaRows =
        areaIds.length > 0
          ? await tx.select().from(areas).where(inArray(areas.id, areaIds))
          : [];
      const areaMap = new Map(areaRows.map((a) => [a.id, a.name]));

      // Active sessions (open or bill_requested)
      const liveSessions = await tx
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.branchId, branchId),
            not(eq(tableSessions.status, "closed")),
          ),
        );

      const sessionByTable = new Map(liveSessions.filter((s) => !s.solo).map((s) => [s.tableId, s]));
      // Oldest walk-up or takeaway order first, so the one waiting longest is on top.
      const soloSessions = liveSessions
        .filter((s) => s.solo)
        .sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
      const sessionIds = liveSessions.map((s) => s.id);

      // Orders for active sessions
      const sessionOrders =
        sessionIds.length > 0
          ? await tx
              .select({
                id: orders.id,
                sessionId: orders.tableSessionId,
                orderNumber: orders.orderNumber,
                tokenNumber: orders.tokenNumber,
                status: orders.status,
                totalPaise: orders.totalPaise,
                placedAt: orders.placedAt,
              })
              .from(orders)
              .where(inArray(orders.tableSessionId, sessionIds))
          : [];

      // Open service requests
      const activeRequests =
        sessionIds.length > 0
          ? await tx
              .select({
                sessionId: serviceRequests.tableSessionId,
                type: serviceRequests.type,
              })
              .from(serviceRequests)
              .where(
                and(
                  inArray(serviceRequests.tableSessionId, sessionIds),
                  inArray(serviceRequests.status, ["open", "acknowledged"]),
                ),
              )
          : [];

      const ordersBySession = new Map<string, typeof sessionOrders>();
      for (const ord of sessionOrders) {
        const list = ordersBySession.get(ord.sessionId) ?? [];
        list.push(ord);
        ordersBySession.set(ord.sessionId, list);
      }

      const requestsBySession = new Map<string, Set<string>>();
      for (const req of activeRequests) {
        const set = requestsBySession.get(req.sessionId) ?? new Set<string>();
        set.add(req.type);
        requestsBySession.set(req.sessionId, set);
      }

      const now = Date.now();

      const soloIds = soloSessions.map((s) => s.id);
      const soloPeople =
        soloIds.length > 0
          ? await tx
              .select({
                sessionId: sessionParticipants.tableSessionId,
                name: sessionParticipants.displayName,
              })
              .from(sessionParticipants)
              .where(inArray(sessionParticipants.tableSessionId, soloIds))
          : [];
      const soloNameBySession = new Map(soloPeople.map((p) => [p.sessionId, p.name]));

      const soloItems = soloSessions.flatMap((session): TableBoardItemView[] => {
        const point = servicePoints.get(session.tableId);
        if (!point) return [];
        const ords = ordersBySession.get(session.id) ?? [];
        const activeOrds = ords.filter(
          (o) => o.status !== "rejected" && o.status !== "cancelled" && o.status !== "settled",
        );
        const totalPaise = ords
          .filter((o) => o.status !== "rejected" && o.status !== "cancelled")
          .reduce((sum, o) => sum + o.totalPaise, 0);
        // A counter guest is known by their token, so the card says that, not the long order number.
        const first = ords.length > 0 ? ords.reduce((a, b) => (a.orderNumber <= b.orderNumber ? a : b)) : null;
        const guest = soloNameBySession.get(session.id) ?? null;
        return [
          {
            kind: point.kind as "walk_up" | "takeaway",
            guestName: guest && guest !== STAFF_ORDER_NAME ? guest : null,
            tableId: point.id,
            tableLabel:
              first === null
                ? point.label
                : first.tokenNumber !== null
                  ? `${point.label} token ${first.tokenNumber}`
                  : `${point.label} #${String(first.orderNumber).padStart(3, "0")}`,
            seats: 0,
            areaId: null,
            areaName: SERVICE_POINT_AREA,
            status: session.status === "bill_requested" ? "bill_requested" : "ordering",
            sessionId: session.id,
            openOrderCount: activeOrds.length,
            oldestOrderMinutes: null,
            totalPaise,
            hasCallWaiter: false,
            hasBillRequest: false,
            cleaningMinutes: null,
          },
        ];
      });

      const tableItems = branchTables.map((t): TableBoardItemView => {
        const session = sessionByTable.get(t.id);
        const areaName = t.areaId ? (areaMap.get(t.areaId) ?? "Main floor") : "Main floor";

        if (!session) {
          return {
            kind: "table",
            guestName: null,
            tableId: t.id,
            tableLabel: t.label,
            seats: t.seats,
            areaId: t.areaId,
            areaName,
            status: t.needsCleaningSince ? "needs_cleaning" : "free",
            sessionId: null,
            openOrderCount: 0,
            oldestOrderMinutes: null,
            totalPaise: 0,
            hasCallWaiter: false,
            hasBillRequest: false,
            cleaningMinutes: t.needsCleaningSince
              ? Math.max(0, Math.floor((now - t.needsCleaningSince.getTime()) / (60 * 1000)))
              : null,
          };
        }

        const ords = ordersBySession.get(session.id) ?? [];
        const activeOrds = ords.filter(
          (o) => o.status !== "rejected" && o.status !== "cancelled" && o.status !== "settled",
        );
        const totalPaise = ords
          .filter((o) => o.status !== "rejected" && o.status !== "cancelled")
          .reduce((sum, o) => sum + o.totalPaise, 0);

        let oldestOrderMinutes: number | null = null;
        const pendingOrds = ords.filter((o) => o.status === "pending_confirmation");
        if (pendingOrds.length > 0) {
          const oldestTime = Math.min(...pendingOrds.map((o) => o.placedAt.getTime()));
          oldestOrderMinutes = Math.floor((now - oldestTime) / (60 * 1000));
        }

        const reqTypes = requestsBySession.get(session.id) ?? new Set();

        const boardStatus = session.status === "bill_requested" ? "bill_requested" : "ordering";

        return {
          kind: "table",
          guestName: null,
          tableId: t.id,
          tableLabel: t.label,
          seats: t.seats,
          areaId: t.areaId,
          areaName,
          status: boardStatus,
          sessionId: session.id,
          openOrderCount: activeOrds.length,
          oldestOrderMinutes,
          totalPaise,
          hasCallWaiter: reqTypes.has("call_waiter"),
          hasBillRequest: reqTypes.has("request_bill"),
          cleaningMinutes: null,
        };
      });

      return [...tableItems, ...soloItems];
    });
  },
);

/**
 * Transfers an active table session to another free table (Tech_5.8.2, UX_5.8.2).
 */
export const transferTableSession = defineService(
  "orders.transferTableSession",
  async (
    ctx: TenantContext,
    sessionId: string,
    targetTableId: string,
  ): Promise<{ sessionId: string; sourceTableId: string; targetTableId: string }> => {
    return forTenant(ctx, async (tx) => {
      const [session] = await tx
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .for("update")
        .limit(1);

      if (!session) throw AppError.notFound("Table session not found");

      if (!can(ctx, "sessions.transfer", { branchId: session.branchId })) {
        throw AppError.forbidden("You do not have permission to transfer table sessions.");
      }

      if (session.status === "closed") {
        throw AppError.rule("Cannot transfer a closed session.");
      }

      if (session.solo) {
        throw AppError.rule("A walk-up or takeaway order has no table to move.");
      }

      const sourceTableId = session.tableId;
      if (sourceTableId === targetTableId) {
        return { sessionId, sourceTableId, targetTableId };
      }

      // Check target table
      const [targetTable] = await tx
        .select()
        .from(tables)
        .where(
          and(
            eq(tables.id, targetTableId),
            eq(tables.branchId, session.branchId),
            eq(tables.kind, "table"),
          ),
        )
        .limit(1);

      if (!targetTable) {
        throw AppError.notFound("Target table does not exist in this outlet.");
      }

      if (targetTable.status === "disabled") {
        throw AppError.rule("Target table is disabled.");
      }

      // Ensure target table has NO active session
      const [targetSession] = await tx
        .select({ id: tableSessions.id })
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.tableId, targetTableId),
            not(eq(tableSessions.status, "closed")),
          ),
        )
        .limit(1);

      if (targetSession) {
        throw AppError.rule("Target table already has an active session. Choose a free table.");
      }

      const now = new Date();

      // Move session
      await tx
        .update(tableSessions)
        .set({ tableId: targetTableId, updatedAt: now })
        .where(eq(tableSessions.id, sessionId));

      // Move orders
      await tx
        .update(orders)
        .set({ tableId: targetTableId, updatedAt: now })
        .where(eq(orders.tableSessionId, sessionId));

      // Move preparation tickets
      await tx
        .update(preparationTickets)
        .set({ tableId: targetTableId, updatedAt: now })
        .where(
          inArray(
            preparationTickets.orderId,
            tx
              .select({ id: orders.id })
              .from(orders)
              .where(eq(orders.tableSessionId, sessionId)),
          ),
        );

      // Move service requests
      await tx
        .update(serviceRequests)
        .set({ tableId: targetTableId, updatedAt: now })
        .where(eq(serviceRequests.tableSessionId, sessionId));

      await audit(tx, {
        organizationId: session.organizationId,
        branchId: session.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "session.transferred",
        entity: { type: "session", id: sessionId },
        before: { tableId: sourceTableId },
        after: { tableId: targetTableId },
        requestId: ctx.requestId ?? null,
      });

      await emitEvent(tx, {
        organizationId: session.organizationId,
        branchId: session.branchId,
        type: "session.transferred",
        aggregateType: "table_session",
        aggregateId: sessionId,
        payload: {
          sessionId,
          sourceTableId,
          targetTableId,
          transferredBy: ctx.userId,
        },
      });

      return { sessionId, sourceTableId, targetTableId };
    });
  },
);

export type ManualCloseResult = {
  sessionId: string;
  status: "closed";
  /** What the guests owed and did not pay, written off on the bill. */
  unpaidPaise: number;
  /** Orders that were waiting for confirmation and were declined. */
  declinedOrders: number;
  /** Orders that were confirmed or being cooked and were cancelled. */
  cancelledOrders: number;
  /** Money the guests paid for food that was then cancelled, which staff still owe back. */
  refundDuePaise: number;
};

/**
 * Manually closes a table session with reason and records unpaid amount (Tech_5.8.3, UX_5.8.3).
 *
 * Closing a table settles everything on it (issue #55):
 * - an order still waiting for confirmation is declined, so nobody can confirm it afterwards;
 * - an order confirmed, being cooked or ready but not served is cancelled with its kitchen tickets (cooked food counts as waste);
 * - an order that was served stays, and whatever of it is still unpaid is written off on the bill, which is then settled with the
 *   amount and the reason on it. The write-off shows in the day's close and reports.
 */
export const manualCloseTableSession = defineService(
  "orders.manualCloseTableSession",
  async (
    ctx: TenantContext,
    sessionId: string,
    reason: string,
    note?: string,
  ): Promise<ManualCloseResult> => {
    return forTenant(ctx, async (tx) => {
      const [peek] = await tx
        .select({ branchId: tableSessions.branchId })
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .limit(1);

      if (!peek) throw AppError.notFound("Table session not found");

      if (!can(ctx, "sessions.close", { branchId: peek.branchId })) {
        throw AppError.forbidden("You do not have permission to close table sessions.");
      }

      // The bill is taken before the session, as a payment takes it, so closing and paying cannot wait on each other.
      const [liveBill] = await tx
        .select({ id: bills.id })
        .from(bills)
        .where(and(eq(bills.tableSessionId, sessionId), ne(bills.status, "void")))
        .for("update")
        .limit(1);

      const [session] = await tx
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .for("update")
        .limit(1);

      if (!session) throw AppError.notFound("Table session not found");

      if (session.status === "closed") {
        return {
          sessionId,
          status: "closed",
          unpaidPaise: session.unpaidPaise,
          declinedOrders: 0,
          cancelledOrders: 0,
          refundDuePaise: 0,
        };
      }

      const now = new Date();
      const closeNote = note ? `${reason}: ${note}` : reason;
      const orderReason = `Table closed: ${closeNote}`;

      const sessionOrders = await tx
        .select()
        .from(orders)
        .where(eq(orders.tableSessionId, sessionId))
        .for("update");

      let declinedOrders = 0;
      let cancelledOrders = 0;
      for (const order of sessionOrders) {
        if (order.status === "pending_confirmation") {
          await transitionOrder(tx, order.id, "rejected", {
            actorType: "staff",
            actorId: ctx.userId,
            reason: orderReason,
          });
          declinedOrders += 1;
        } else if (order.status === "confirmed" || order.status === "in_preparation" || order.status === "ready") {
          const tickets = await tx
            .select()
            .from(preparationTickets)
            .where(eq(preparationTickets.orderId, order.id))
            .for("update");
          await cancelOrderRowsTx(tx, order, tickets, orderReason, ctx.userId ?? null);
          cancelledOrders += 1;
        }
      }

      // What was served is owed. Settle the bill for it, writing off what was not paid.
      const hasServed = sessionOrders.some((o) => o.status === "served");
      const billId = liveBill?.id ?? (hasServed ? await ensureBillTx(tx, sessionId) : null);
      const settlement = billId
        ? await writeOffBillTx(tx, { userId: ctx.userId }, billId, closeNote)
        : { writtenOffPaise: 0, refundDuePaise: 0 };
      const unpaidPaise = settlement.writtenOffPaise;

      await tx
        .update(tableSessions)
        .set({
          status: "closed",
          closeReason: "staff_closed",
          closeNote,
          closedBy: ctx.userId,
          closedAt: now,
          unpaidPaise,
          updatedAt: now,
        })
        .where(eq(tableSessions.id, sessionId));
      if (!session.solo) await markNeedsCleaningTx(tx, session.tableId, now);

      // Resolve open service requests
      await tx
        .update(serviceRequests)
        .set({ status: "done", doneBy: ctx.userId, doneAt: now, updatedAt: now })
        .where(
          and(
            eq(serviceRequests.tableSessionId, sessionId),
            inArray(serviceRequests.status, ["open", "acknowledged"]),
          ),
        );

      await audit(tx, {
        organizationId: session.organizationId,
        branchId: session.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "session.manual_closed",
        entity: { type: "session", id: sessionId },
        after: {
          reason,
          note: note ?? null,
          unpaidPaise,
          declinedOrders,
          cancelledOrders,
          refundDuePaise: settlement.refundDuePaise,
        },
        requestId: ctx.requestId ?? null,
      });

      await emitEvent(tx, {
        organizationId: session.organizationId,
        branchId: session.branchId,
        type: "session.closed",
        aggregateType: "table_session",
        aggregateId: sessionId,
        payload: {
          sessionId,
          closeReason: "staff_closed",
          closeNote,
          unpaidPaise,
          declinedOrders,
          cancelledOrders,
          closedBy: ctx.userId,
          isTest: session.isTest,
        },
      });

      return {
        sessionId,
        status: "closed",
        unpaidPaise,
        declinedOrders,
        cancelledOrders,
        refundDuePaise: settlement.refundDuePaise,
      };
    });
  },
);
