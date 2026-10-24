import { AppError, toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { resolveStaffRequest } from "@/modules/access";
import { extractMenuPage, MAX_PAGE_BYTES } from "@/modules/menu-extract";

/**
 * Reads one page of a menu picture (Tech_3.5.4). The browser has already turned photos and PDF pages into images of
 * a sensible size and sends them one page at a time, so each request stays small and a slow model only holds up
 * one page. The person and the restaurant come from the session. Nothing is stored.
 */
registerOperation({ name: "route:menu.extract", kind: "route", tenantScoped: true });

// Free models can take a minute or more, and a failing one is retried and then replaced by the next, so allow the most the platform gives.
export const maxDuration = 300;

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
    // The size is checked before the body is read, so an upload that hides its size cannot fill the server's memory.
    const declared = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_PAGE_BYTES + 64 * 1024) {
      throw AppError.validation("This picture is too large. Keep each page under 3 MB.");
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw AppError.validation("Choose a picture of your menu.");
    }
    const page = await extractMenuPage(req.ctx, Buffer.from(await file.arrayBuffer()));
    return Response.json(page, { status: 200, headers });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers });
  }
}
