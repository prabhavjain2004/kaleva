import { and, eq } from "drizzle-orm";
import { forVerifiedTable } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { customerAccountLinks, orgCustomers } from "./schema";
import { latestConsents, readRules } from "./service";

/**
 * Recognising a returning guest (issue #76). A customer signs in with Google before ordering (decision A90), so a returning guest is
 * known by that account. What links the account to the restaurant's guest record is a person at the restaurant: when staff attach a
 * paid bill to a guest and exactly one Google account ordered at that table, that account is linked. A phone number the customer typed
 * never links anything, because it is unverified (HLD_4.5.3), so nobody can see another guest's points by typing their number.
 *
 * The link is per restaurant. An account linked at one restaurant is a stranger at every other.
 */

export type RecognisedGuest = {
  /** The name on the restaurant's guest record, if it has one. */
  name: string | null;
  /** Loyalty points, shown only when the restaurant runs a loyalty scheme and the guest agreed to it. Otherwise null. */
  points: number | null;
};

/** The guest record behind a signed-in customer at this table's restaurant, or null when staff have not linked one. */
export const getRecognisedGuest = defineService(
  "crm.getRecognisedGuest",
  async (
    table: { organizationId: string; branchId: string },
    customerUserId: string,
  ): Promise<RecognisedGuest | null> => {
    return forVerifiedTable(table.organizationId, table.branchId, async (tx) => {
      const [row] = await tx
        .select({
          customerId: orgCustomers.id,
          name: orgCustomers.name,
          balance: orgCustomers.loyaltyBalance,
        })
        .from(customerAccountLinks)
        .innerJoin(orgCustomers, eq(orgCustomers.id, customerAccountLinks.customerId))
        .where(
          and(
            eq(customerAccountLinks.organizationId, table.organizationId),
            eq(customerAccountLinks.customerUserId, customerUserId),
          ),
        )
        .limit(1);
      if (!row) return null;
      const rules = await readRules(tx, table.organizationId);
      const consents = await latestConsents(tx, [row.customerId]);
      const showPoints = rules.enabled && consents.get(row.customerId)?.loyalty === true;
      return { name: row.name, points: showPoints ? row.balance : null };
    });
  },
);

/**
 * "Forget me": removes the link between this Google account and the restaurant's guest record. The guest record, its points and every
 * bill stay, because the restaurant keeps its financial history. After this the account is a stranger here until staff link it again.
 */
export const forgetRecognisedGuest = defineService(
  "crm.forgetRecognisedGuest",
  async (
    table: { organizationId: string; branchId: string },
    customerUserId: string,
  ): Promise<{ removed: boolean }> => {
    return forVerifiedTable(table.organizationId, table.branchId, async (tx) => {
      const removed = await tx
        .delete(customerAccountLinks)
        .where(
          and(
            eq(customerAccountLinks.organizationId, table.organizationId),
            eq(customerAccountLinks.customerUserId, customerUserId),
          ),
        )
        .returning({ id: customerAccountLinks.id });
      return { removed: removed.length > 0 };
    });
  },
);
