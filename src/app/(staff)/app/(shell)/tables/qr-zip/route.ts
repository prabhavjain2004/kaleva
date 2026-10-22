import { zipSync, strToU8 } from "fflate";
import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { resolveStaffRequest } from "@/modules/access";
import { listQrCards } from "@/modules/tables";

/** Every live QR code of one outlet as a zip of SVG files (Tech_2.4.4). Access is checked by `listQrCards`. */
registerOperation({ name: "route:tables.qrZip", kind: "route", tenantScoped: true });

export async function GET(request: Request): Promise<Response> {
  const req = await resolveStaffRequest();
  if (!req?.ctx) return Response.json({ error: { code: "unauthenticated", message: "Sign in to continue." } }, { status: 401 });
  const branchId = new URL(request.url).searchParams.get("branchId") ?? "";
  try {
    const cards = await listQrCards(req.ctx, branchId);
    const files: Record<string, Uint8Array> = {};
    const used = new Set<string>();
    for (const c of cards) {
      const base = c.label.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "table";
      let name = `qr-${base}.svg`;
      for (let n = 2; used.has(name); n++) name = `qr-${base}-${n}.svg`;
      used.add(name);
      files[name] = strToU8(c.svg);
    }
    const zip = zipSync(files);
    return new Response(new Uint8Array(zip), {
      headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="qr-codes.zip"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
