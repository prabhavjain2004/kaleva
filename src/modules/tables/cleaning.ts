import { and, eq, isNull } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { assertBranchVisible } from "@/modules/tenancy";
import { tables } from "./schema";

/**
 * Tables that need cleaning (issue #80). When a session on a real table ends, the table is marked as needing cleaning from that
 * moment. Staff tap Cleaned, or the next session on the table clears it. It is a staff signal only: guests can still scan and order.
 */

/** Marks a real table as needing cleaning. Runs inside the transaction that closes the session. The first mark keeps its time. */
export async function markNeedsCleaningTx(tx: Tx, tableId: string, at: Date): Promise<void> {
  await tx
    .update(tables)
    .set({ needsCleaningSince: at })
    .where(and(eq(tables.id, tableId), eq(tables.kind, "table"), isNull(tables.needsCleaningSince)));
}

/** Clears the mark. Runs inside the transaction that starts a new session on the table. */
export async function clearNeedsCleaningTx(tx: Tx, tableId: string): Promise<void> {
  await tx.update(tables).set({ needsCleaningSince: null }).where(eq(tables.id, tableId));
}

/** Staff say the table has been cleaned. Anyone who can see sessions at the outlet may do it. */
export const markTableCleaned = defineService(
  "tables.markTableCleaned",
  async (ctx: TenantContext, tableId: string): Promise<void> => {
    requireUuid(tableId, "table");
    await forTenant(ctx, async (tx) => {
      const [table] = await tx.select().from(tables).where(eq(tables.id, tableId)).for("update").limit(1);
      if (!table || table.kind !== "table") throw AppError.notFound("We could not find that table.");
      await assertBranchVisible(tx, table.branchId);
      if (!can(ctx, "sessions.view", { branchId: table.branchId })) {
        throw AppError.forbidden("You do not have permission to mark tables cleaned.");
      }
      if (!table.needsCleaningSince) return;
      await tx.update(tables).set({ needsCleaningSince: null }).where(eq(tables.id, tableId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: table.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "table.cleaned",
        entity: { type: "table", id: tableId, name: table.label },
        before: { needsCleaningSince: table.needsCleaningSince.toISOString() },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);
