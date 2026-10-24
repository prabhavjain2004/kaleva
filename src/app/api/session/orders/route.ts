import { toErrorResponse } from "@/lib/errors";
import { NO_STORE, readParticipantCookie, readTableCookie } from "@/lib/http/customer";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { getSessionTracking } from "@/modules/orders";

/** `GET /api/session/orders` (Tech_4.8.1): the orders of the caller's table session. Polled every few seconds. */
registerOperation({ name: "route:orders.sessionOrders", kind: "route", tenantScoped: true });

export async function GET(request: Request): Promise<Response> {
  try {
    const table = await readTableCookie();
    if (!table) {
      return Response.json(
        { state: "none", participantName: null, peopleOrdering: 0, orders: [], closedAt: null, receiptPath: null },
        { headers: NO_STORE },
      );
    }
    await enforceRateLimit(RULES.publicRead, `${clientIp(request.headers) ?? "unknown"}:${table.tableId}`);
    return Response.json(await getSessionTracking(table, await readParticipantCookie()), {
      headers: NO_STORE,
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: NO_STORE });
  }
}
