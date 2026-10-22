import { serverEnv } from "@/lib/env";
import { toErrorResponse } from "@/lib/errors";
import { NO_STORE, writeTableCookie } from "@/lib/http/customer";
import { registerOperation } from "@/lib/http/pipeline";
import { assertSameOrigin, clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { can, resolveStaffRequest } from "@/modules/access";
import { issueTableContext } from "@/modules/orders";
import { resolveQrToken } from "@/modules/tables";

/**
 * Starts a table visit (Tech_4.4.2): checks the scanned code and sets the signed table cookie. Every invalid, revoked or unknown
 * code answers the same way, so nobody can find out which codes exist (HLD_4.4.2). A member of staff can ask for a test table
 * (Tech_4.7.6); that is honoured only for a signed-in person of the same restaurant.
 */
registerOperation({ name: "route:orders.enterTable", kind: "route", tenantScoped: false });

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request, serverEnv().APP_URL);
    await enforceRateLimit(RULES.scan, clientIp(request.headers) ?? "unknown");
    const body = (await request.json().catch(() => ({}))) as { token?: unknown; test?: unknown };
    const scanned = typeof body.token === "string" ? await resolveQrToken(body.token) : null;
    if (!scanned) {
      return Response.json(
        { error: { code: "not_found", message: "This QR code is not working. Please ask a member of staff for help." } },
        { status: 404, headers: NO_STORE },
      );
    }
    let test = false;
    if (body.test === true) {
      const staff = await resolveStaffRequest();
      test =
        !!staff?.ctx &&
        staff.ctx.orgId === scanned.organizationId &&
        (staff.ctx.kind === "admin" || can(staff.ctx, "settings.manage"));
    }
    await writeTableCookie(
      issueTableContext({
        organizationId: scanned.organizationId,
        branchId: scanned.branchId,
        tableId: scanned.tableId,
        test,
      }),
    );
    return Response.json({ ok: true, tableLabel: scanned.label, test }, { headers: NO_STORE });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: NO_STORE });
  }
}
