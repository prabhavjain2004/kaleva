import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { handlePaymentWebhook } from "@/modules/billing";

/**
 * Online customer payment webhooks (Tech_8.4.1). Only a verified webhook records a payment: the
 * guest's browser coming back from the gateway proves nothing. Raw body, signature checked first,
 * 503 and nothing accepted when no secret is configured.
 */
registerOperation({ name: "route:webhooks.payments", kind: "route", tenantScoped: false });

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  try {
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
    const signature =
      request.headers.get("x-kaleva-signature") ?? request.headers.get("x-razorpay-signature");
    const result = await handlePaymentWebhook(raw, signature);
    return Response.json({ ok: true, outcome: result.outcome }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    if (status >= 500) logger.error("payment webhook failed", { status });
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
