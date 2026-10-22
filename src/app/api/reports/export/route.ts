import { AppError, toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { requireTenantContext } from "@/modules/access";
import { exportReportCsv, type ExportType } from "@/modules/reports";

registerOperation({ name: "route:reports.export", kind: "route", tenantScoped: true });

export async function GET(request: Request): Promise<Response> {
  try {
    const ctx = await requireTenantContext();
    const url = new URL(request.url);
    const typeParam = url.searchParams.get("type");
    if (!typeParam || !["sales", "items", "payments", "discounts"].includes(typeParam)) {
      throw AppError.validation("Invalid export type. Must be sales, items, payments, or discounts.");
    }
    const type = typeParam as ExportType;
    const branchId = url.searchParams.get("branchId") || undefined;
    const from = url.searchParams.get("from") || undefined;
    const to = url.searchParams.get("to") || undefined;

    const { filename, csv } = await exportReportCsv(ctx, type, {
      branchId,
      from,
      to,
    });

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status });
  }
}
