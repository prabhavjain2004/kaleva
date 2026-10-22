import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import {
  getDiscountsAndVoidsReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  type ReportFilter,
} from "./service";

export type ExportType = "sales" | "items" | "payments" | "discounts";

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatRupees(paise: number): string {
  return (paise / 100).toFixed(2);
}

/**
 * 7.4: Generates structured CSV text for reporting exports (Tech_7.4.1, PRD_7.4.1).
 */
export const exportReportCsv = defineService(
  "reports.exportReportCsv",
  async (
    ctx: TenantContext,
    type: ExportType,
    filter: ReportFilter = {},
  ): Promise<{ filename: string; csv: string }> => {
    if (!can(ctx, "reports.export", { branchId: filter.branchId })) {
      throw AppError.forbidden("You do not have permission to export report data.");
    }

    return forTenant(ctx, async (tx) => {
      let csv = "";
      const now = new Date().toISOString().split("T")[0]!;
      const filename = `kaleva-${type}-${now}.csv`;

      if (type === "sales") {
        const data = await getOverviewReport(ctx, filter);
        const headers = ["Date", "Bills Count", "Net Sales (₹)", "Total Billed (₹)", "Collected (₹)"];
        const rows = data.dailyTrend.map((d) => [
          d.date,
          d.billsCount,
          formatRupees(d.netSalesPaise),
          formatRupees(d.totalBilledPaise),
          formatRupees(d.collectedPaise),
        ]);
        csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
      } else if (type === "items") {
        const data = await getItemPerformanceReport(ctx, filter);
        const headers = ["Item Name", "Variant", "Quantity Sold", "Gross (₹)", "Discount (₹)", "Net (₹)"];
        const rows = data.items.map((i) => [
          i.itemName,
          i.variantName,
          i.quantitySold,
          formatRupees(i.grossPaise),
          formatRupees(i.discountPaise),
          formatRupees(i.netPaise),
        ]);
        csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
      } else if (type === "payments") {
        const data = await getPaymentMethodsReport(ctx, filter);
        const headers = ["Payment Method", "Transactions Count", "Amount Collected (₹)", "Share (%)"];
        const rows = data.methods.map((m) => [
          m.method.toUpperCase(),
          m.count,
          formatRupees(m.amountPaise),
          `${m.sharePercent}%`,
        ]);
        csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
      } else if (type === "discounts") {
        const data = await getDiscountsAndVoidsReport(ctx, filter);
        const headers = ["Date", "Adjustment Type", "Amount (₹)", "Reason", "Bill ID"];
        const rows = data.adjustments.map((a) => [
          a.createdAt.split("T")[0],
          a.type.replace(/_/g, " ").toUpperCase(),
          formatRupees(a.amountPaise),
          a.reason,
          a.billId,
        ]);
        csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
      }

      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: filter.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "report.exported",
        entity: { type: "export", id: filename },
        after: { type, filter },
      });

      return { filename, csv };
    });
  },
);
