import { AppError, toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { resolveStaffRequest } from "@/modules/access";
import { MAX_UPLOAD_BYTES, uploadImage, type MediaPurpose } from "@/modules/media";

/**
 * Picture upload (Tech_3.3.1). The person and the restaurant come from the session, never from the form.
 * The service checks permission, decodes and re-encodes the image (type, size and metadata are decided
 * there) and stores it under the restaurant's own path. The browser has already cropped and shrunk the
 * picture (UX_3.3.1), so a normal upload is well under the size limit.
 */
registerOperation({ name: "route:media.upload", kind: "route", tenantScoped: true });

const headers = { "Cache-Control": "no-store" };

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
    // The size is checked before the body is read. A request that does not say how big it is is refused, so a
    // chunked upload cannot make the server hold an unbounded body in memory.
    const declared = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_UPLOAD_BYTES + 64 * 1024) {
      throw AppError.validation("This file is too large. Maximum 4 MB.", {
        file: ["This file is too large. Maximum 4 MB."],
      });
    }
    const form = await request.formData();
    const file = form.get("file");
    const purpose = form.get("purpose");
    if (!(file instanceof File)) {
      throw AppError.validation("Choose a photo to upload.", {
        file: ["Choose a photo to upload."],
      });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw AppError.validation("This file is too large. Maximum 4 MB.", {
        file: ["This file is too large. Maximum 4 MB."],
      });
    }
    const media = await uploadImage(
      req.ctx,
      purpose as MediaPurpose,
      Buffer.from(await file.arrayBuffer()),
    );
    return Response.json(media, { status: 201, headers });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers });
  }
}
