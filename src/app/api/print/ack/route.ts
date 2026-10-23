import { z } from "zod";
import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { authenticateApiKey } from "@/modules/integrations";
import { ackBridgeJob } from "@/modules/printing";

/** The print bridge says a job printed, or that the printer had a problem (ADR 0002). */
registerOperation({ name: "route:print.ack", kind: "route", tenantScoped: false });

const headers = { "Cache-Control": "no-store" };
const schema = z.object({ jobId: z.uuid(), ok: z.boolean(), error: z.string().max(200).optional() });

export async function POST(request: Request): Promise<Response> {
  try {
    await enforceRateLimit(RULES.apiKey, clientIp(request.headers) ?? "unknown");
    const auth = await authenticateApiKey(request.headers.get("authorization"));
    if (!auth || !auth.scopes.includes("print:bridge") || !auth.branchId) {
      return Response.json(
        { error: { code: "unauthenticated", message: "Send a valid printer key." } },
        { status: 401, headers },
      );
    }
    const raw = await request.text();
    if (raw.length > 4096) return new Response("Payload too large", { status: 413 });
    let json: unknown = {};
    try {
      json = raw ? JSON.parse(raw) : {};
    } catch {
      json = {};
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return Response.json(
        { error: { code: "validation_failed", message: "Send jobId and ok." } },
        { status: 400, headers },
      );
    }
    const found = await ackBridgeJob(auth.organizationId, auth.branchId, parsed.data.jobId, {
      ok: parsed.data.ok,
      error: parsed.data.error,
    });
    return Response.json({ ok: found }, { headers });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers });
  }
}
