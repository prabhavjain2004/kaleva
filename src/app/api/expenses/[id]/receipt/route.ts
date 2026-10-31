import { toErrorResponse } from "@/lib/errors";
import { registerOperation } from "@/lib/http/pipeline";
import { requireTenantContext } from "@/modules/access";
import { getExpenseReceipt } from "@/modules/expenses";

/**
 * Shows the receipt picture of one expense (braindump A63). The person must be signed in to the restaurant and
 * allowed to see that outlet's expenses. Marked private so the picture is never cached or indexed.
 */
registerOperation({ name: "route:expenses.receipt", kind: "route", tenantScoped: true });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const ctx = await requireTenantContext();
    const { id } = await params;
    const file = await getExpenseReceipt(ctx, id);
    return new Response(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": 'inline; filename="receipt.webp"',
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  }
}
