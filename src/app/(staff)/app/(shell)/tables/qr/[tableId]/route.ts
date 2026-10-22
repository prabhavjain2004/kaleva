import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { resolveStaffRequest } from "@/modules/access";
import { getTableQr, renderQrPng } from "@/modules/tables";

/**
 * A table's QR code as SVG or PNG (Tech_2.4.4). Needs a signed-in person with QR access to that table's outlet, which
 * `getTableQr` checks; another restaurant's table answers "not found". The response is never cached.
 */
registerOperation({ name: "route:tables.qrDownload", kind: "route", tenantScoped: true });

export async function GET(request: Request, context: { params: Promise<{ tableId: string }> }): Promise<Response> {
  const req = await resolveStaffRequest();
  if (!req?.ctx) return Response.json({ error: { code: "unauthenticated", message: "Sign in to continue." } }, { status: 401 });
  const { tableId } = await context.params;
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "png" ? "png" : "svg";
  const download = url.searchParams.get("download") === "1";
  try {
    const qr = await getTableQr(req.ctx, tableId);
    const name = `qr-${qr.label.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "table"}`;
    const headers: Record<string, string> = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(download ? { "Content-Disposition": `attachment; filename="${name}.${format}"` } : {}),
    };
    if (format === "png") {
      const png = await renderQrPng(qr.url);
      return new Response(new Uint8Array(png), { headers: { ...headers, "Content-Type": "image/png" } });
    }
    return new Response(qr.svg, { headers: { ...headers, "Content-Type": "image/svg+xml; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
