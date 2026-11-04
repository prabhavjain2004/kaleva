import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { organizations } from "./schema";

export type OrganizationStatus = "active" | "suspended" | "pending_deletion" | "deleted";

/**
 * Changes a restaurant's `status` inside the caller's open transaction.
 *
 * The restaurant's own database role (`kaleva_app`) has no UPDATE on `organizations.status`, so a bug in a restaurant
 * session cannot suspend, reactivate or delete a restaurant by editing that column. The few lifecycle flows that really must
 * change it (a deletion request and its cancellation, the deletion purge, and a payment lifting a billing suspension) call
 * this instead. It steps into the platform role for the one statement and steps back out, so the rest of the transaction
 * stays under the restaurant's own role and row-level security.
 *
 * `onlyFrom` makes the change conditional on the current status, so a flow can never move a restaurant out of a state it
 * did not expect (for example, a payment lifting a suspension never touches a restaurant that is not suspended).
 */
export async function setOrganizationStatus(
  tx: Tx,
  organizationId: string,
  status: OrganizationStatus,
  options: { onlyFrom?: OrganizationStatus; now?: Date } = {},
): Promise<void> {
  await tx.execute(sql.raw("set local role kaleva_platform"));
  await tx
    .update(organizations)
    .set({ status, updatedAt: options.now ?? new Date() })
    .where(
      options.onlyFrom
        ? and(eq(organizations.id, organizationId), eq(organizations.status, options.onlyFrom))
        : eq(organizations.id, organizationId),
    );
  await tx.execute(sql.raw("reset role"));
}
