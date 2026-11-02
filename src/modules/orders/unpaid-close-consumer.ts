import { and, eq, sql } from "drizzle-orm";
import { adoptOrganization } from "@/lib/db/scope";
import { registerOutboxConsumer } from "@/lib/outbox";
import { tables } from "@/modules/tables/schema";
import { splitCloseNote } from "./close-reasons";
import { notifications, tableSessions } from "./schema";

/**
 * Tells the outlet when a table was closed with money unpaid (issue #74). The close writes a `session.closed` event in its own
 * transaction, and this consumer turns that event into an alert for the outlet's managers, so nothing is sent from inside the
 * request. The alert belongs to the outlet, and only people who may see reports and close tables at that outlet are shown it.
 * Safe to see the same event twice: a second alert for the same table session is not written. A practice table sends none.
 */
export function registerUnpaidCloseConsumer(): void {
  registerOutboxConsumer({
    name: "unpaid-close",
    handles: (type) => type === "session.closed",
    handle: async (tx, event) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      const unpaidPaise = typeof payload.unpaidPaise === "number" ? payload.unpaidPaise : 0;
      if (unpaidPaise <= 0 || payload.isTest === true || !event.branchId) return;
      const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : event.aggregateId;

      // The event came from our own outbox, so its restaurant can be trusted. Work inside it.
      await adoptOrganization(tx, event.organizationId);

      const [already] = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.branchId, event.branchId),
            eq(notifications.type, "table_closed_unpaid"),
            sql`${notifications.metadata}->>'tableSessionId' = ${sessionId}`,
          ),
        )
        .limit(1);
      if (already) return;

      const [row] = await tx
        .select({ label: tables.label })
        .from(tableSessions)
        .innerJoin(tables, eq(tables.id, tableSessions.tableId))
        .where(eq(tableSessions.id, sessionId))
        .limit(1);
      const tableLabel = row?.label ?? "A table";
      const closeNote = typeof payload.closeNote === "string" ? payload.closeNote : null;
      const { reason } = splitCloseNote(closeNote);

      await tx.insert(notifications).values({
        organizationId: event.organizationId,
        branchId: event.branchId,
        type: "table_closed_unpaid",
        title: "Table closed with money unpaid",
        body: `${tableLabel} was closed with ${(unpaidPaise / 100).toFixed(2)} rupees unpaid.${reason ? ` Reason: ${reason}.` : ""}`,
        metadata: {
          tableSessionId: sessionId,
          tableLabel,
          unpaidPaise,
          reason,
          closedBy: typeof payload.closedBy === "string" ? payload.closedBy : null,
          // Only people who hold both of these at this outlet are meant to see it.
          audience: ["reports.view", "sessions.close"],
        },
      });
    },
  });
}
