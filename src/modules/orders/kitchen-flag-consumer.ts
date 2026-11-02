import { and, eq, sql } from "drizzle-orm";
import { adoptOrganization } from "@/lib/db/scope";
import { registerOutboxConsumer } from "@/lib/outbox";
import { tables } from "@/modules/tables/schema";
import { notifications } from "./schema";

/**
 * Tells the outlet when the kitchen says a dish cannot be made (issue #79). The flag is written in its own transaction with a
 * `ticket.cannot_make` event; this turns the event into an alert for the outlet, once per flag, so nothing is sent from inside the
 * request. The alert belongs to the outlet, and the people meant to decide are those who may confirm orders there: the Orders screen
 * shows the open flags to them. Safe to see the same event twice.
 */
export function registerKitchenFlagConsumer(): void {
  registerOutboxConsumer({
    name: "kitchen-flags",
    handles: (type) => type === "ticket.cannot_make",
    handle: async (tx, event) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (payload.isTest === true || !event.branchId) return;
      const flagId = typeof payload.flagId === "string" ? payload.flagId : event.aggregateId;
      await adoptOrganization(tx, event.organizationId);

      const [already] = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.branchId, event.branchId),
            eq(notifications.type, "kitchen_cannot_make"),
            sql`${notifications.metadata}->>'flagId' = ${flagId}`,
          ),
        )
        .limit(1);
      if (already) return;

      const tableId = typeof payload.tableId === "string" ? payload.tableId : null;
      const [table] = tableId
        ? await tx.select({ label: tables.label }).from(tables).where(eq(tables.id, tableId)).limit(1)
        : [];
      const where = table?.label ?? "A table";
      const dish = typeof payload.itemName === "string" ? payload.itemName : "A dish";
      await tx.insert(notifications).values({
        organizationId: event.organizationId,
        branchId: event.branchId,
        type: "kitchen_cannot_make",
        title: "The kitchen cannot make a dish",
        body: `${where}: ${dish} cannot be made. Replace it, remove it or decline the order.`,
        metadata: {
          flagId,
          ticketId: typeof payload.ticketId === "string" ? payload.ticketId : null,
          orderId: typeof payload.orderId === "string" ? payload.orderId : null,
          tableLabel: where,
          itemName: dish,
          reason: typeof payload.reason === "string" ? payload.reason : null,
          // Only people who hold this at this outlet are meant to decide.
          audience: ["orders.confirm"],
        },
      });
    },
  });
}
