import { rupees, toCsv } from "@/lib/csv";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { bills } from "@/modules/billing/schema";
import { REPORT_EXPORT_ROW_LIMIT, enqueueExport, registerExportBuilder } from "@/modules/exports";
import {
  getDiscountsAndVoidsReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  type ReportFilter,
} from "./service";

export const EXPORT_TYPES = ["sales", "items", "payments", "discounts", "accounting"] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

type BuiltCsv = { filename: string; csv: string; rowCount: number };

async function buildReportCsv(
  ctx: TenantContext,
  type: ExportType,
  filter: ReportFilter,
): Promise<BuiltCsv> {
  const stamp = new Date().toISOString().split("T")[0]!;
  const filename = `kaleva-${type}-${stamp}.csv`;

  if (type === "sales") {
    const data = await getOverviewReport(ctx, filter);
    const rows = data.dailyTrend.map((d) => [
      d.date,
      d.billsCount,
      rupees(d.netSalesPaise),
      rupees(d.totalBilledPaise),
      rupees(d.collectedPaise),
    ]);
    return {
      filename,
      rowCount: rows.length,
      csv: toCsv(["Date", "Bills Count", "Net Sales (₹)", "Total Billed (₹)", "Collected (₹)"], rows),
    };
  }
  if (type === "items") {
    const data = await getItemPerformanceReport(ctx, filter);
    const rows = data.items.map((i) => [
      i.itemName,
      i.variantName,
      i.quantitySold,
      rupees(i.grossPaise),
      rupees(i.discountPaise),
      rupees(i.netPaise),
    ]);
    return {
      filename,
      rowCount: rows.length,
      csv: toCsv(
        ["Item Name", "Variant", "Quantity Sold", "Gross (₹)", "Discount (₹)", "Net (₹)"],
        rows,
      ),
    };
  }
  if (type === "payments") {
    const data = await getPaymentMethodsReport(ctx, filter);
    const rows = data.methods.map((m) => [
      m.method.toUpperCase(),
      m.count,
      rupees(m.amountPaise),
      `${m.sharePercent}%`,
    ]);
    return {
      filename,
      rowCount: rows.length,
      csv: toCsv(["Payment Method", "Transactions Count", "Amount Collected (₹)", "Share (%)"], rows),
    };
  }
  if (type === "accounting") {
    // A sales register an accountant can load into a ledger: one row per paid, non-practice bill,
    // dated by its invoice date (Tech_9.6.1). Expenses are never part of it.
    const rows = await forTenant(ctx, async (tx) => {
      const conditions = [eq(bills.status, "paid"), eq(bills.isTest, false)];
      if (filter.branchId) conditions.push(eq(bills.branchId, filter.branchId));
      if (filter.from) conditions.push(gte(bills.invoiceDate, filter.from));
      if (filter.to) conditions.push(lte(bills.invoiceDate, filter.to));
      return tx
        .select()
        .from(bills)
        .where(and(...conditions))
        .orderBy(asc(bills.invoiceDate), asc(bills.invoiceNumber))
        .limit(20000);
    });
    const lines = rows.map((b) => [
      b.invoiceDate,
      b.invoiceNumber,
      rupees(b.subtotalPaise),
      rupees(b.discountPaise),
      rupees(b.serviceChargePaise),
      rupees(b.taxTotalPaise),
      rupees(b.roundOffPaise),
      rupees(b.totalPaise),
      rupees(b.paidPaise),
    ]);
    return {
      filename,
      rowCount: lines.length,
      csv: toCsv(
        ["Invoice date", "Invoice number", "Subtotal (₹)", "Discount (₹)", "Service charge (₹)", "Tax (₹)", "Round off (₹)", "Total (₹)", "Paid (₹)"],
        lines,
      ),
    };
  }
  const data = await getDiscountsAndVoidsReport(ctx, filter);
  const rows = data.adjustments.map((a) => [
    a.createdAt.split("T")[0],
    a.type.replace(/_/g, " ").toUpperCase(),
    rupees(a.amountPaise),
    a.reason,
    a.billId,
  ]);
  return {
    filename,
    rowCount: rows.length,
    csv: toCsv(["Date", "Adjustment Type", "Amount (₹)", "Reason", "Bill ID"], rows),
  };
}

async function auditExport(
  ctx: TenantContext,
  type: ExportType,
  filter: ReportFilter,
  filename: string,
  how: "direct" | "job",
): Promise<void> {
  await forTenant(ctx, (tx) =>
    audit(tx, {
      organizationId: ctx.orgId,
      branchId: filter.branchId,
      actor: { type: "staff", id: ctx.userId },
      action: "report.exported",
      entity: { type: "export", id: filename },
      after: { type, filter, how },
      requestId: ctx.requestId ?? null,
    }),
  );
}

export type ReportExportResult =
  | { queued: false; filename: string; csv: string }
  | { queued: true; exportId: string };

/**
 * 7.4: CSV for a report (Tech_7.4.1, Tech_7.4.2, PRD_7.4.1). A report within the row limit comes
 * back at once. A bigger one is built by a job and the person gets an emailed link that expires
 * in 24 hours. Every export is permissioned and audited.
 */
export const exportReportCsv = defineService(
  "reports.exportReportCsv",
  async (
    ctx: TenantContext,
    type: ExportType,
    filter: ReportFilter = {},
  ): Promise<ReportExportResult> => {
    if (!can(ctx, "reports.export", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have permission to export report data.");
    }
    if (!EXPORT_TYPES.includes(type)) {
      throw AppError.validation("Invalid export type. Must be sales, items, payments, or discounts.");
    }
    const built = await buildReportCsv(ctx, type, filter);
    if (built.rowCount > REPORT_EXPORT_ROW_LIMIT) {
      const { exportId } = await enqueueExport(ctx, {
        kind: "report_csv",
        params: { type, branchId: filter.branchId, from: filter.from, to: filter.to },
        what: `Your ${type} report`,
      });
      return { queued: true, exportId };
    }
    await auditExport(ctx, type, filter, built.filename, "direct");
    return { queued: false, filename: built.filename, csv: built.csv };
  },
);

/** Registers how the export job builds a report. Called at the start of the job route. */
export function registerReportExportBuilder(): void {
  registerExportBuilder("report_csv", async (ctx, params) => {
    const type = params.type as ExportType;
    const filter: ReportFilter = {
      branchId: typeof params.branchId === "string" ? params.branchId : undefined,
      from: typeof params.from === "string" ? params.from : undefined,
      to: typeof params.to === "string" ? params.to : undefined,
    };
    // The person is checked again now, with the access they have at this moment.
    if (!can(ctx, "reports.export", { branchId: filter.branchId })) {
      throw new Error("You no longer have permission to export report data.");
    }
    if (!EXPORT_TYPES.includes(type)) throw new Error("Invalid export type.");
    const built = await buildReportCsv(ctx, type, filter);
    await auditExport(ctx, type, filter, built.filename, "job");
    return {
      fileName: built.filename,
      contentType: "text/csv; charset=utf-8",
      bytes: Buffer.from(`﻿${built.csv}`, "utf8"),
    };
  });
}
