import { adoptOrganization } from "@/lib/db/scope";
import { registerOutboxConsumer } from "@/lib/outbox";
import { reverseLoyaltyForRefundTx } from "./service";

/**
 * The guest record follows refunds (issue #53). When a refund is issued, the bill's `bill.refunded` event reaches here and the
 * points and spend it earned are taken back. Safe to see the same event twice: the reversal changes nothing once it has run.
 */
export function registerCrmConsumer(): void {
  registerOutboxConsumer({
    name: "crm",
    handles: (type) => type === "bill.refunded",
    handle: async (tx, event) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      const billId = typeof payload.billId === "string" ? payload.billId : event.aggregateId;
      // The event came from our own outbox, so its restaurant can be trusted. Work inside it.
      await adoptOrganization(tx, event.organizationId);
      await reverseLoyaltyForRefundTx(tx, billId);
    },
  });
}
