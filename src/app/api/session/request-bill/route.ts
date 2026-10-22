import { toErrorResponse } from "@/lib/errors";
import { NO_STORE, readParticipantCookie, readTableCookie } from "@/lib/http/customer";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { requestBill } from "@/modules/orders";

/**
 * `POST /api/session/request-bill` (Tech_5.6.2). Customer requests the bill from their table.
 */
registerOperation({ name: "route:orders.requestBill", kind: "route", tenantScoped: true });

export async function POST(request: Request): Promise<Response> {
  try {
    const table = await readTableCookie();
    const participantToken = await readParticipantCookie();

    if (!table || !participantToken) {
      return Response.json(
        { error: "Table context required" },
        { status: 401, headers: NO_STORE },
      );
    }

    await enforceRateLimit(
      RULES.sensitiveAction,
      `${clientIp(request.headers) ?? "unknown"}:${table.tableId}`,
    );

    const result = await requestBill(table, participantToken);
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: NO_STORE });
  }
}
