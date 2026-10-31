import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { requireTenantContext } from "@/modules/access";
import { exportCustomers } from "@/modules/crm";

registerOperation({ name: "route:customers.export", kind: "route", tenantScoped: true });

/** The guest list as a CSV for people with the export permission. Every download is recorded (PRD section 10.6). */
export async function GET(): Promise<Response> {
  try {
    const ctx = await requireTenantContext();
    const { filename, csv } = await exportCustomers(ctx);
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
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
