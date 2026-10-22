import { toErrorResponse } from "@/lib/errors";
import { NO_STORE, readParticipantCookie, readTableCookie } from "@/lib/http/customer";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { getRealtime, ordersChannel, sessionChannel, ticketsChannel } from "@/lib/realtime";
import { can, reachableBranchIds, resolveStaffRequest } from "@/modules/access";
import { getSessionTracking } from "@/modules/orders";

/**
 * `POST /api/realtime/token` (Tech_5.5.3).
 * Issues an authorized token for realtime channels.
 * - Staff get channel capabilities based on their permissions and assigned branches.
 * - Table guests get subscribe capability limited to their own table session channel.
 */
registerOperation({ name: "route:realtime.token", kind: "route", tenantScoped: true });

export async function POST(request: Request): Promise<Response> {
  try {
    const realtime = getRealtime();

    // 1. Check for staff session
    const staffReq = await resolveStaffRequest();
    if (staffReq && staffReq.ctx) {
      const { ctx } = staffReq;
      const branches = reachableBranchIds(ctx);
      const capabilities: Record<string, string[]> = {};

      const branchList = branches === "*" ? ["*"] : branches;

      for (const b of branchList) {
        if (can(ctx, "orders.view", { branchId: b === "*" ? undefined : b }) || ctx.kind === "admin") {
          capabilities[`org:${ctx.orgId}:branch:${b}:orders`] = ["subscribe"];
        }
        if (can(ctx, "tickets.view", { branchId: b === "*" ? undefined : b }) || ctx.kind === "admin") {
          capabilities[`org:${ctx.orgId}:branch:${b}:tickets:*`] = ["subscribe"];
          capabilities[`org:${ctx.orgId}:branch:${b}:tickets`] = ["subscribe"];
        }
      }

      const tokenResult = await realtime.createToken(`staff:${ctx.userId}`, capabilities);
      return Response.json(tokenResult, { headers: NO_STORE });
    }

    // 2. Check for customer table session
    const table = await readTableCookie();
    const participantToken = await readParticipantCookie();

    if (table && participantToken) {
      await enforceRateLimit(
        RULES.publicRead,
        `${clientIp(request.headers) ?? "unknown"}:${table.tableId}`,
      );

      const tracking = await getSessionTracking(table, participantToken);
      if (tracking.state === "open" || tracking.state === "bill_requested") {
        // Customer can only subscribe to their own table session channel (Tech_5.5.3)
        const capabilities: Record<string, string[]> = {};
        // Find session channel
        const channelName = sessionChannel(table.tableId);
        capabilities[channelName] = ["subscribe"];

        const tokenResult = await realtime.createToken(`guest:${table.tableId}`, capabilities);
        return Response.json(tokenResult, { headers: NO_STORE });
      }
    }

    return new Response("Unauthorized", { status: 401, headers: NO_STORE });
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    return Response.json(body, { status, headers: NO_STORE });
  }
}
