import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { handleBillingWebhook } from "@/modules/subscriptions";

/**
 * Subscription billing webhooks (Tech_8.3.2). The body is read raw, because the signature covers
 * the exact bytes. An unsigned or wrongly signed request is refused before anything is read from it,
 * and without a configured secret the route answers 503 and accepts nothing.
 */
registerOperation({ name: "route:webhooks.billing", kind: "route", tenantScoped: false });

const MAX_BODY_BYTES = 256 * 1024;

export async function POST(request: Request): Promise<Response> {
  try {
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
    const signature =
      request.headers.get("x-kaleva-signature") ?? request.headers.get("x-razorpay-signature");
    const result = await handleBillingWebhook(raw, signature);
    return Response.json({ ok: true, outcome: result.outcome }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    if (status >= 500) logger.error("billing webhook failed", { status });
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
