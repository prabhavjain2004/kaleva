import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { resolveStaffRequest } from "@/modules/access";
import { checkHandleAvailability } from "@/modules/publicpage";

/**
 * Live check for the page address picker (Tech_2.3.2). Needs a signed-in person, is rate limited per person, and only
 * reveals whether an address is free, which is public anyway. It reads no tenant data.
 */
registerOperation({ name: "route:publicpage.handleCheck", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  const req = await resolveStaffRequest();
  if (!req) return Response.json({ error: { code: "unauthenticated", message: "Sign in to continue." } }, { status: 401 });
  const url = new URL(request.url);
  const handle = (url.searchParams.get("handle") ?? "").slice(0, 80);
  const city = (url.searchParams.get("city") ?? "").slice(0, 60);
  try {
    const result = await checkHandleAvailability(
      { handle, ...(city ? { city } : {}), ...(req.ctx ? { currentOrganizationId: req.ctx.orgId } : {}) },
      req.session.user.id,
    );
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
