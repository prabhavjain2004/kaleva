import { and, desc, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { excludeTestRows } from "@/lib/db/test-flag";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible } from "@/modules/tenancy";
import { audit } from "@/modules/audit";
import { auditLogs } from "@/modules/audit/schema";
import { bills, payments, refunds } from "./schema";

export type DailyReconciliationReport = {
  branchId: string;
  businessDate: string;
  totalBillsCount: number;
  totalBilledPaise: number;
  totalPaidPaise: number;
  totalRefundedPaise: number;
  netCollectedPaise: number;
  byMethod: Record<string, { count: number; amountPaise: number }>;
  expectedCashPaise: number;
  countedCashPaise: number | null;
  variancePaise: number | null;
  notes: string | null;
  closedAt: string | null;
};

/**
 * Generates the daily reconciliation report comparing bills and recorded payments by method (Tech_6.8.1).
 */
export const getDailyReconciliation = defineService(
  "billing.getDailyReconciliation",
  async (
    ctx: TenantContext,
    branchId: string,
    businessDate: string,
  ): Promise<DailyReconciliationReport> => {
    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, branchId);

      // 1. Fetch payments for this branch on the business date
      const datePayments = await tx
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.branchId, branchId),
            eq(payments.businessDate, businessDate),
            excludeTestRows(payments.isTest),
          ),
        );

      // 2. Fetch refunds for this branch on the business date
      const dateRefunds = await tx
        .select()
        .from(refunds)
        .where(
          and(
            eq(refunds.branchId, branchId),
            eq(refunds.businessDate, businessDate),
            excludeTestRows(refunds.isTest),
          ),
        );

      // 3. Fetch bills paid or created on this date
      const dateBills = await tx
        .select()
        .from(bills)
        .where(
          and(
            eq(bills.branchId, branchId),
            eq(bills.invoiceDate, businessDate),
            excludeTestRows(bills.isTest),
          ),
        );

      const totalBillsCount = dateBills.length;
      const totalBilledPaise = dateBills.reduce((sum: number, b) => sum + b.totalPaise, 0);

      const totalPaidPaise = datePayments.reduce((sum: number, p) => sum + p.amountPaise, 0);
      const totalRefundedPaise = dateRefunds.reduce((sum: number, r) => sum + r.amountPaise, 0);
      const netCollectedPaise = totalPaidPaise - totalRefundedPaise;

      // Group payments by method
      const byMethod: Record<string, { count: number; amountPaise: number }> = {
        cash: { count: 0, amountPaise: 0 },
        upi_manual: { count: 0, amountPaise: 0 },
        card_manual: { count: 0, amountPaise: 0 },
        online: { count: 0, amountPaise: 0 },
        other: { count: 0, amountPaise: 0 },
      };

      for (const p of datePayments) {
        const m = p.method in byMethod ? p.method : "other";
        byMethod[m]!.count += 1;
        byMethod[m]!.amountPaise += p.amountPaise;
      }

      const expectedCashPaise = byMethod.cash?.amountPaise ?? 0;

      // The counted cash is the latest entry the cashier recorded for this day. It lives in the audit log, so there is no
      // second copy to keep in step: recording again simply adds a newer entry.
      const [existingRecord] = await tx
        .select({ after: auditLogs.after, occurredAt: auditLogs.occurredAt })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, "billing.reconciliation_recorded"),
            eq(auditLogs.entityId, branchId),
            sql`${auditLogs.after} ->> 'businessDate' = ${businessDate}`,
          ),
        )
        .orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id))
        .limit(1);
      const recorded = (existingRecord?.after ?? null) as { countedCashPaise?: number; variancePaise?: number; notes?: string | null } | null;

      return {
        branchId,
        businessDate,
        totalBillsCount,
        totalBilledPaise,
        totalPaidPaise,
        totalRefundedPaise,
        netCollectedPaise,
        byMethod,
        expectedCashPaise,
        countedCashPaise: recorded?.countedCashPaise ?? null,
        variancePaise: recorded?.variancePaise ?? null,
        notes: recorded?.notes ?? null,
        closedAt: existingRecord ? existingRecord.occurredAt.toISOString() : null,
      };
    });
  },
);

/**
 * Records counted cash and variance for a business day (Tech_6.8.1, UX_6.8.1).
 */
export const recordDailyReconciliation = defineService(
  "billing.recordDailyReconciliation",
  async (
    ctx: TenantContext,
    branchId: string,
    businessDate: string,
    countedCashPaise: number,
    notes?: string,
  ) => {
    if (!can(ctx, "billing.manage")) {
      throw AppError.forbidden("You do not have permission to manage billing reconciliation.");
    }

    return forTenant(ctx, async (tx: Tx) => {
      await assertBranchVisible(tx, branchId);

      const report = await getDailyReconciliation(ctx, branchId, businessDate);
      const variancePaise = countedCashPaise - report.expectedCashPaise;
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "billing.reconciliation_recorded",
        entity: { type: "branch", id: branchId },
        after: {
          businessDate,
          expectedCashPaise: report.expectedCashPaise,
          countedCashPaise,
          variancePaise,
          notes: notes?.trim() || null,
        },
      });

      return {
        success: true,
        businessDate,
        expectedCashPaise: report.expectedCashPaise,
        countedCashPaise,
        variancePaise,
      };
    });
  },
);
