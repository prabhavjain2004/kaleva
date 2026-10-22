import { and, asc, gt, isNull, lt, ne, eq } from "drizzle-orm";
import { withScope } from "@/lib/db/scope";
import { emitEvent } from "@/lib/outbox";
import { getBranchSettingsValues } from "@/modules/tenancy";
import { tableSessions } from "./schema";

/**
 * Stale-session alert (Tech_4.6.4). A session that has been open longer than its outlet's alert time raises one alert for
 * the manager. The job never closes anything: a long meal is normal, and closing is a decision for people (HLD_4.6.4).
 * Test sessions are skipped. Each session is alerted once.
 */
export async function alertStaleSessions(now: Date = new Date()): Promise<{ checked: number; alerted: number }> {
  let checked = 0;
  let alerted = 0;
  let after: string | null = null;
  for (let page = 0; page < 50; page += 1) {
    // Anything open for at least an hour is a candidate; the exact limit is the outlet's own setting, checked below.
    const cutoff = new Date(now.getTime() - 60 * 60 * 1000);
    const candidates: { id: string; organizationId: string; branchId: string; tableId: string; openedAt: Date }[] = await withScope(
      { system: true },
      (tx) =>
        tx
          .select({
            id: tableSessions.id,
            organizationId: tableSessions.organizationId,
            branchId: tableSessions.branchId,
            tableId: tableSessions.tableId,
            openedAt: tableSessions.openedAt,
          })
          .from(tableSessions)
          .where(
            and(
              ne(tableSessions.status, "closed"),
              eq(tableSessions.isTest, false),
              isNull(tableSessions.staleAlertedAt),
              lt(tableSessions.openedAt, cutoff),
              after ? gt(tableSessions.id, after) : undefined,
            ),
          )
          .orderBy(asc(tableSessions.id))
          .limit(200),
    );
    if (candidates.length === 0) break;
    checked += candidates.length;
    for (const s of candidates) {
      const raised = await withScope({ orgId: s.organizationId, branchIds: [s.branchId] }, async (tx) => {
        const settings = await getBranchSettingsValues(tx, s.branchId);
        const limitMs = (settings?.staleSessionAlertHours ?? 4) * 60 * 60 * 1000;
        if (now.getTime() - s.openedAt.getTime() < limitMs) return false;
        // Mark first and only alert if this run was the one that marked it, so two overlapping runs raise one alert.
        const marked = await tx
          .update(tableSessions)
          .set({ staleAlertedAt: now })
          .where(and(eq(tableSessions.id, s.id), isNull(tableSessions.staleAlertedAt)))
          .returning({ id: tableSessions.id });
        if (marked.length === 0) return false;
        await emitEvent(tx, {
          organizationId: s.organizationId,
          branchId: s.branchId,
          type: "session.stale",
          aggregateType: "table_session",
          aggregateId: s.id,
          payload: { sessionId: s.id, tableId: s.tableId, openedAt: s.openedAt.toISOString() },
          dedupeKey: `session.stale:${s.id}`,
        });
        return true;
      });
      if (raised) alerted += 1;
    }
    after = candidates[candidates.length - 1]?.id ?? null;
    if (candidates.length < 200) break;
  }
  return { checked, alerted };
}
