import { and, eq, isNotNull } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { sessionParticipants } from "@/modules/orders/schema";
import { customerAccountLinks } from "./schema";

/**
 * Inside the transaction that attaches a bill to a guest: links the Google account that ordered at the bill's table, but only when it
 * is exactly one account. With none (nobody signed in) or several (a shared table, so which one is the guest is unknown) it does
 * nothing. An account that is already linked here keeps its first link. Returns whether a link was made.
 */
export async function linkAccountForBillTx(
  tx: Tx,
  organizationId: string,
  bill: { id: string; tableSessionId: string },
  customerId: string,
): Promise<boolean> {
  const accounts = await tx
    .selectDistinct({ customerUserId: sessionParticipants.customerUserId })
    .from(sessionParticipants)
    .where(and(eq(sessionParticipants.tableSessionId, bill.tableSessionId), isNotNull(sessionParticipants.customerUserId)));
  const only = accounts.length === 1 ? accounts[0]!.customerUserId : null;
  if (!only) return false;
  const made = await tx
    .insert(customerAccountLinks)
    .values({ organizationId, customerUserId: only, customerId, billId: bill.id })
    .onConflictDoNothing()
    .returning({ id: customerAccountLinks.id });
  return made.length > 0;
}
