import { AppError, toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { resolveStaffRequest } from "@/modules/access";
import { uploadReceipt } from "@/modules/expenses";
import { MAX_UPLOAD_BYTES } from "@/modules/media";

/**
 * Receipt picture upload for an expense (braindump A63). Like the menu picture upload, the person and the restaurant
 * come from the session; the service checks that this person may record expenses at the outlet, decodes the picture
 * and writes it to the private file store. The answer is only an id that the expense form sends back when it saves.
 */
registerOperation({ name: "route:expenses.uploadReceipt", kind: "route", tenantScoped: true });

const headers = { "Cache-Control": "no-store" };
const TOO_LARGE = "This file is too large. Maximum 4 MB.";

export async function POST(request: Request): Promise<Response> {
  const req = await resolveStaffRequest();
  if (!req?.ctx) {
    return Response.json(
      { error: { code: "unauthenticated", message: "Sign in to continue." } },
      { status: 401, headers },
    );
  }
  try {
    await enforceRateLimit(RULES.upload, req.ctx.userId);
    // The size is checked before the body is read, so a chunked upload cannot make the server hold an unbounded body.
    const declared = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_UPLOAD_BYTES + 64 * 1024) {
      throw AppError.validation(TOO_LARGE, { file: [TOO_LARGE] });
    }
    const form = await request.formData();
    const file = form.get("file");
    const branchId = form.get("branchId");
    if (!(file instanceof File)) {
      throw AppError.validation("Choose a photo to upload.", { file: ["Choose a photo to upload."] });
    }
    if (typeof branchId !== "string") {
      throw AppError.validation("Choose the outlet.", { branchId: ["Choose the outlet."] });
    }
    if (file.size > MAX_UPLOAD_BYTES) throw AppError.validation(TOO_LARGE, { file: [TOO_LARGE] });
    const receipt = await uploadReceipt(req.ctx, branchId, Buffer.from(await file.arrayBuffer()));
    return Response.json(receipt, { status: 201, headers });
  } catch (error) {
    if (!(error instanceof AppError)) {
      logger.error("receipt upload failed", {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
    }
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers });
  }
}
