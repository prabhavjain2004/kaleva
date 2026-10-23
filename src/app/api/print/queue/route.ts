import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { authenticateApiKey } from "@/modules/integrations";
import { claimBridgeJobs } from "@/modules/printing";

/**
 * The print bridge collects queued jobs for its outlet as ESC/POS bytes (ADR 0002, Tech_9.5.1).
 * Needs an API key with the `print:bridge` scope, which belongs to one outlet. A job is not handed
 * out again for 30 seconds.
 */
registerOperation({ name: "route:print.queue", kind: "route", tenantScoped: false });

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  try {
    await enforceRateLimit(RULES.apiKey, clientIp(request.headers) ?? "unknown");
    const auth = await authenticateApiKey(request.headers.get("authorization"));
    if (!auth || !auth.scopes.includes("print:bridge") || !auth.branchId) {
      return Response.json(
        { error: { code: "unauthenticated", message: "Send a valid printer key." } },
        { status: 401, headers },
      );
    }
    const jobs = await claimBridgeJobs(auth.organizationId, auth.branchId);
    return Response.json({ jobs }, { headers });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers });
  }
}
