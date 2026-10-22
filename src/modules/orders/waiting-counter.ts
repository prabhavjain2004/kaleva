import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { registerWaitingOrdersCounter } from "@/modules/outlets";
import { orders } from "./schema";

/**
 * Counts orders waiting for confirmation for an outlet (Tech_2.2.1, PRD_2.2.1, Phase 5).
 * Registered with the outlets module so the "turn off confirmation" dialog shows the live count.
 */
export async function countWaitingOrders(tx: Tx, branchId: string): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(
        eq(orders.branchId, branchId),
        eq(orders.status, "pending_confirmation"),
      ),
    );

  return row?.count ?? 0;
}

// Register with outlets module
registerWaitingOrdersCounter(countWaitingOrders);
