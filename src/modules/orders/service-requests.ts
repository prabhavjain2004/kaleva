import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forVerifiedTable } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { tableWaiterAssignments } from "@/modules/access/schema";
import { getUsersByIds } from "@/modules/identity";
import { assertBranchVisible } from "@/modules/tenancy";
import { readTableRow } from "@/modules/tables";
import { tables } from "@/modules/tables/schema";
import { findParticipant } from "./sessions";
import { requestEmphasis, sortByEmphasis, type RequestEmphasis } from "./service-request-routing";
import {
  notifications,
  serviceRequests,
  tableSessions,
  type ServiceRequestStatus,
  type ServiceRequestType,
} from "./schema";
import type { TableContext } from "./table-context";

export type ServiceRequestView = {
  id: string;
  tableSessionId: string;
  tableId: string;
  tableLabel: string;
  type: ServiceRequestType;
  status: ServiceRequestStatus;
  createdAt: string;
  ageMinutes: number;
  acknowledgedAt: string | null;
  /** The waiter who looks after this table, if one is assigned (issue #75). */
  assignedWaiterName: string | null;
  /** How strongly to show it to the person looking (issue #75). `normal` when the table has no waiter. */
  emphasis: RequestEmphasis;
};

/**
 * Customer calls the waiter from their table phone (Tech_5.6.1, UX_5.6.1).
 * Duplicate requests within the same open session fold into one.
 */
export const callWaiter = defineService(
  "orders.callWaiter",
  async (
    table: TableContext,
    participantToken: string,
  ): Promise<{ requestId: string; folded: boolean }> => {
    return forVerifiedTable(table.organizationId, table.branchId, async (tx: Tx) => {
      const participant = await findParticipant(tx, table.tableId, participantToken);
      if (!participant) {
        throw AppError.notFound("No active participant found for this table session.");
      }

      const sessionId = participant.sessionId;
      const tableData = await readTableRow(tx, table.tableId);
      const tableLabel = tableData?.label ?? "Table";

      // Duplicate folding (Tech_5.6.1): check for existing open or acknowledged request
      const [existing] = await tx
        .select({ id: serviceRequests.id })
        .from(serviceRequests)
        .where(
          and(
            eq(serviceRequests.tableSessionId, sessionId),
            eq(serviceRequests.type, "call_waiter"),
            inArray(serviceRequests.status, ["open", "acknowledged"]),
          ),
        )
        .limit(1);

      if (existing) {
        return { requestId: existing.id, folded: true };
      }

      const now = new Date();
      const [created] = await tx
        .insert(serviceRequests)
        .values({
          organizationId: table.organizationId,
          branchId: table.branchId,
          tableSessionId: sessionId,
          tableId: table.tableId,
          type: "call_waiter",
          status: "open",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: serviceRequests.id });

      if (!created) throw new Error("Failed to create service request");

      await tx.insert(notifications).values({
        organizationId: table.organizationId,
        branchId: table.branchId,
        type: "waiter_call",
        title: "Waiter Call",
        body: `${tableLabel} requested waiter assistance`,
        metadata: {
          tableId: table.tableId,
          tableLabel,
          tableSessionId: sessionId,
          requestId: created.id,
        },
        createdAt: now,
      });

      await emitEvent(tx, {
        organizationId: table.organizationId,
        branchId: table.branchId,
        type: "service_request.created",
        aggregateType: "service_request",
        aggregateId: created.id,
        payload: {
          requestId: created.id,
          tableId: table.tableId,
          tableLabel,
          tableSessionId: sessionId,
          type: "call_waiter",
        },
      });

      return { requestId: created.id, folded: false };
    });
  },
);

/**
 * Customer requests the bill from their phone (Tech_5.6.2, UX_5.6.2).
 * Moves session to bill_requested in one transaction, blocking further orders.
 */
export const requestBill = defineService(
  "orders.requestBill",
  async (
    table: TableContext,
    participantToken: string,
  ): Promise<{ requestId: string; folded: boolean }> => {
    return forVerifiedTable(table.organizationId, table.branchId, async (tx: Tx) => {
      const participant = await findParticipant(tx, table.tableId, participantToken);
      if (!participant) {
        throw AppError.notFound("No active participant found for this table session.");
      }

      const sessionId = participant.sessionId;
      const [session] = await tx
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .for("update")
        .limit(1);

      if (!session) {
        throw AppError.rule("This table does not have an active session right now.");
      }

      const now = new Date();
      if (session.status === "open") {
        await tx
          .update(tableSessions)
          .set({ status: "bill_requested", updatedAt: now })
          .where(eq(tableSessions.id, session.id));

        await emitEvent(tx, {
          organizationId: table.organizationId,
          branchId: table.branchId,
          type: "session.bill_requested",
          aggregateType: "table_session",
          aggregateId: session.id,
          payload: { sessionId: session.id, tableId: table.tableId },
        });
      }

      const tableData = await readTableRow(tx, table.tableId);
      const tableLabel = tableData?.label ?? "Table";

      const [existing] = await tx
        .select({ id: serviceRequests.id })
        .from(serviceRequests)
        .where(
          and(
            eq(serviceRequests.tableSessionId, session.id),
            eq(serviceRequests.type, "request_bill"),
            inArray(serviceRequests.status, ["open", "acknowledged"]),
          ),
        )
        .limit(1);

      if (existing) {
        return { requestId: existing.id, folded: true };
      }

      const [created] = await tx
        .insert(serviceRequests)
        .values({
          organizationId: table.organizationId,
          branchId: table.branchId,
          tableSessionId: session.id,
          tableId: table.tableId,
          type: "request_bill",
          status: "open",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: serviceRequests.id });

      if (!created) throw new Error("Failed to create service request");

      await tx.insert(notifications).values({
        organizationId: table.organizationId,
        branchId: table.branchId,
        type: "bill_request",
        title: "Bill Requested",
        body: `${tableLabel} requested the bill`,
        metadata: {
          tableId: table.tableId,
          tableLabel,
          tableSessionId: session.id,
          requestId: created.id,
        },
        createdAt: now,
      });

      await emitEvent(tx, {
        organizationId: table.organizationId,
        branchId: table.branchId,
        type: "service_request.created",
        aggregateType: "service_request",
        aggregateId: created.id,
        payload: {
          requestId: created.id,
          tableId: table.tableId,
          tableLabel,
          tableSessionId: session.id,
          type: "request_bill",
        },
      });

      return { requestId: created.id, folded: false };
    });
  },
);

/**
 * Lists active service requests for an outlet (UX_5.6.1).
 */
export const listServiceRequests = defineService(
  "orders.listServiceRequests",
  async (ctx: TenantContext, branchId: string): Promise<ServiceRequestView[]> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "service.requests.view", { branchId })) {
        throw AppError.forbidden("You do not have permission to view service requests.");
      }

      const rows = await tx
        .select()
        .from(serviceRequests)
        .where(
          and(
            eq(serviceRequests.branchId, branchId),
            inArray(serviceRequests.status, ["open", "acknowledged"]),
          ),
        )
        .orderBy(asc(serviceRequests.createdAt));

      if (rows.length === 0) return [];

      const tableIds = [...new Set(rows.map((r) => r.tableId))];
      const tableRows = await tx
        .select({ id: tables.id, label: tables.label })
        .from(tables)
        .where(inArray(tables.id, tableIds));

      const tableMap = new Map(tableRows.map((t) => [t.id, t.label]));
      const assigned = await tx
        .select({ tableId: tableWaiterAssignments.tableId, userId: tableWaiterAssignments.userId })
        .from(tableWaiterAssignments)
        .where(inArray(tableWaiterAssignments.tableId, tableIds));
      const waiterByTable = new Map(assigned.map((a) => [a.tableId, a.userId]));
      const waiterNames = await getUsersByIds([...new Set(assigned.map((a) => a.userId))]);
      const nowDate = new Date();
      const now = nowDate.getTime();

      const views = rows.map((r) => ({
        id: r.id,
        tableSessionId: r.tableSessionId,
        tableId: r.tableId,
        tableLabel: tableMap.get(r.tableId) ?? "Table",
        type: r.type as ServiceRequestType,
        status: r.status as ServiceRequestStatus,
        createdAt: r.createdAt.toISOString(),
        ageMinutes: Math.floor((now - r.createdAt.getTime()) / (60 * 1000)),
        acknowledgedAt: r.acknowledgedAt ? r.acknowledgedAt.toISOString() : null,
        assignedWaiterName: waiterByTable.has(r.tableId) ? (waiterNames.get(waiterByTable.get(r.tableId)!)?.name ?? null) : null,
        // The viewer is the acting person, so on a shared tablet "yours" follows whoever entered their PIN.
        emphasis: requestEmphasis({
          assignedUserId: waiterByTable.get(r.tableId) ?? null,
          viewerUserId: ctx.userId,
          status: r.status as "open" | "acknowledged",
          createdAt: r.createdAt,
          now: nowDate,
        }),
      }));
      return sortByEmphasis(views);
    });
  },
);

/**
 * Acknowledges a service request ("On the way", UX_5.6.1).
 */
export const acknowledgeServiceRequest = defineService(
  "orders.acknowledgeServiceRequest",
  async (ctx: TenantContext, requestId: string): Promise<{ requestId: string; status: ServiceRequestStatus }> => {
    return forTenant(ctx, async (tx) => {
      const [req] = await tx
        .select()
        .from(serviceRequests)
        .where(eq(serviceRequests.id, requestId))
        .for("update")
        .limit(1);

      if (!req) throw AppError.notFound("Service request not found");

      if (!can(ctx, "service.requests.respond", { branchId: req.branchId })) {
        throw AppError.forbidden("You do not have permission to respond to service requests.");
      }

      const now = new Date();
      await tx
        .update(serviceRequests)
        .set({
          status: "acknowledged",
          acknowledgedBy: ctx.userId,
          acknowledgedAt: now,
          updatedAt: now,
        })
        .where(eq(serviceRequests.id, requestId));

      await emitEvent(tx, {
        organizationId: req.organizationId,
        branchId: req.branchId,
        type: "service_request.acknowledged",
        aggregateType: "service_request",
        aggregateId: requestId,
        payload: { requestId, acknowledgedBy: ctx.userId },
      });

      return { requestId, status: "acknowledged" };
    });
  },
);

/**
 * Completes a service request (removes from active strip, UX_5.6.1).
 */
export const resolveServiceRequest = defineService(
  "orders.resolveServiceRequest",
  async (ctx: TenantContext, requestId: string): Promise<{ requestId: string; status: ServiceRequestStatus }> => {
    return forTenant(ctx, async (tx) => {
      const [req] = await tx
        .select()
        .from(serviceRequests)
        .where(eq(serviceRequests.id, requestId))
        .for("update")
        .limit(1);

      if (!req) throw AppError.notFound("Service request not found");

      if (!can(ctx, "service.requests.respond", { branchId: req.branchId })) {
        throw AppError.forbidden("You do not have permission to respond to service requests.");
      }

      const now = new Date();
      await tx
        .update(serviceRequests)
        .set({
          status: "done",
          doneBy: ctx.userId,
          doneAt: now,
          updatedAt: now,
        })
        .where(eq(serviceRequests.id, requestId));

      await emitEvent(tx, {
        organizationId: req.organizationId,
        branchId: req.branchId,
        type: "service_request.done",
        aggregateType: "service_request",
        aggregateId: requestId,
        payload: { requestId, doneBy: ctx.userId },
      });

      return { requestId, status: "done" };
    });
  },
);

/**
 * Unlocks ordering after a bill request (Tech_5.6.2, UX_5.6.2).
 * Returns the session to `open` and marks open request_bill requests as done.
 */
export const unlockTableOrdering = defineService(
  "orders.unlockTableOrdering",
  async (ctx: TenantContext, sessionId: string): Promise<{ sessionId: string; status: string }> => {
    return forTenant(ctx, async (tx) => {
      const [session] = await tx
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .for("update")
        .limit(1);

      if (!session) throw AppError.notFound("Table session not found");

      if (!can(ctx, "sessions.unlock_ordering", { branchId: session.branchId })) {
        throw AppError.forbidden("You do not have permission to unlock table ordering.");
      }

      if (session.status !== "bill_requested") {
        throw AppError.rule("This table is not currently blocked by a bill request.");
      }

      const now = new Date();
      await tx
        .update(tableSessions)
        .set({ status: "open", updatedAt: now })
        .where(eq(tableSessions.id, sessionId));

      // Resolve open bill requests
      await tx
        .update(serviceRequests)
        .set({ status: "done", doneBy: ctx.userId, doneAt: now, updatedAt: now })
        .where(
          and(
            eq(serviceRequests.tableSessionId, sessionId),
            eq(serviceRequests.type, "request_bill"),
            inArray(serviceRequests.status, ["open", "acknowledged"]),
          ),
        );

      await emitEvent(tx, {
        organizationId: session.organizationId,
        branchId: session.branchId,
        type: "session.ordering_unlocked",
        aggregateType: "table_session",
        aggregateId: sessionId,
        payload: { sessionId, unlockedBy: ctx.userId },
      });

      return { sessionId, status: "open" };
    });
  },
);
