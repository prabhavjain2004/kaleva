import { serverEnv } from "@/lib/env";
import { AppError, toErrorResponse } from "@/lib/errors";
import {
  NO_STORE,
  readParticipantCookie,
  requireTableCookie,
  writeParticipantCookie,
} from "@/lib/http/customer";
import { registerOperation } from "@/lib/http/pipeline";
import { getCustomerFromHeaders } from "@/modules/identity";
import { assertSameOrigin, clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { participantTokenFor, placeOrder } from "@/modules/orders";

/**
 * `POST /api/orders` (Tech_4.7.2). The table comes from the signed table cookie and the person from the participant cookie,
 * never from the body. The first order of a visit also needs the customer's Google sign-in (Tech_4.5.6). The idempotency key
 * header makes a retry return the same order. The cart's prices are never read.
 */
registerOperation({ name: "route:orders.create", kind: "route", tenantScoped: true });

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request, serverEnv().APP_URL);
    if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
      throw AppError.validation("We could not read your order.");
    }
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > 200_000) throw AppError.validation("That order is too large.");
    const table = await requireTableCookie();
    await enforceRateLimit(RULES.publicOrder, `${clientIp(request.headers) ?? "unknown"}:${table.tableId}`);
    const key = request.headers.get("idempotency-key");
    const body = (await request.json().catch(() => null)) as unknown;
    if (!body || typeof body !== "object") throw AppError.validation("We could not read your order.");
    // The customer realm's own cookie, never the staff one. Only the first order of a visit needs it.
    const customer = await getCustomerFromHeaders(request.headers);
    const result = await placeOrder(table, await readParticipantCookie(), key ?? "", body, customer);
    // The first order of a visit gives the person a participant cookie. A replay of that order sets the same one again.
    if (result.newParticipant && key) await writeParticipantCookie(participantTokenFor(key, table.tableId));
    return Response.json(result, { status: 201, headers: NO_STORE });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: NO_STORE });
  }
}
