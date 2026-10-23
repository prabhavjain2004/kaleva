import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { requireTenantContext } from "@/modules/access";
import { getExportDownload } from "@/modules/exports";

/**
 * Downloads a finished export (Tech_7.4.2, Tech_8.6.2). The emailed link carries a signed token that
 * expires in 24 hours, and the person must also be signed in to the restaurant it belongs to.
 * Marked private so the file is never cached or indexed.
 */
registerOperation({ name: "route:exports.download", kind: "route", tenantScoped: true });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  try {
    const ctx = await requireTenantContext();
    const { token } = await params;
    const file = await getExportDownload(ctx, token);
    return new Response(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.fileName.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
