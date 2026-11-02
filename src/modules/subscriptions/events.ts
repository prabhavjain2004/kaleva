import type { Tx } from "@/lib/db";
import { audit, type EntitlementEventType } from "@/modules/audit";

/**
 * What happened to an outlet's plan or add-on (Tech_8.2.1): a trial started, a payment renewed it, free days were granted,
 * a refund shortened it. Written in the same transaction as the change, as one audit row per event (action
 * `entitlement_event.<type>`, entity name the product), so the history sits with every other who-did-what record.
 */
export async function recordEntitlementEvent(
  tx: Tx,
  organizationId: string,
  branchId: string,
  productSlug: string,
  type: EntitlementEventType,
  detail: string | null,
  paymentId: string | null = null,
  actorType: "system" | "staff" | "platform" = "system",
): Promise<void> {
  await audit(tx, {
    organizationId,
    branchId,
    actor: { type: actorType },
    action: `entitlement_event.${type}`,
    entity: { type: "branch_entitlement", id: branchId, name: productSlug },
    after: { detail, paymentId },
  });
}
