import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { authenticateApiKey, getSalesFeed } from "@/modules/integrations";

/**
 * Payments for one business day, for accounting tools (Tech_9.6.1). Needs an API key with the
 * `read:sales` scope. A missing, unknown or revoked key all get the same 401.
 */
registerOperation({ name: "route:v1.sales", kind: "route", tenantScoped: false });

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request): Promise<Response> {
  try {
    await enforceRateLimit(RULES.apiKey, clientIp(request.headers) ?? "unknown");
    const auth = await authenticateApiKey(request.headers.get("authorization"));
    if (!auth) {
      return Response.json(
        { error: { code: "unauthenticated", message: "Send a valid API key." } },
        { status: 401, headers },
      );
    }
    const date = new URL(request.url).searchParams.get("date") ?? "";
    const rows = await getSalesFeed(auth, date);
    return Response.json({ date, payments: rows }, { headers });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers });
  }
}
