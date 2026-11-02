import { toErrorResponse } from "@/lib/errors";
import { NO_STORE, readParticipantCookie, readTableCookie } from "@/lib/http/customer";
import { registerOperation } from "@/lib/http/pipeline";
import { clientIp } from "@/lib/http/request";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { getRealtime, ordersChannel, sessionChannel, ticketsChannel } from "@/lib/realtime";
import { can, reachableBranchIds, resolveStaffRequest, type TenantContext } from "@/modules/access";
import { getSessionTracking } from "@/modules/orders";

/**
 * `POST /api/realtime/token` (Tech_5.5.3).
 * Issues an authorized token for realtime channels.
 * - Staff get channel capabilities based on their permissions and assigned branches.
 * - Table guests get subscribe capability limited to their own table session channel.
 */
registerOperation({ name: "route:realtime.token", kind: "route", tenantScoped: true });

/** The screen says which outlet it shows, so it can listen to that outlet's channels. A missing or odd value means none. */
async function readBranchId(request: Request): Promise<string | null> {
  try {
    const body = (await request.json()) as { branchId?: unknown };
    const id = typeof body.branchId === "string" ? body.branchId : "";
    return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * The exact channels this person may listen to at one outlet. Every ticket and service event is also published on the
 * orders channel, so that one covers all staff screens. Someone who may only see tickets gets the unrouted tickets
 * channel, and their screen keeps the faster fallback refresh.
 */
function staffChannelsFor(ctx: TenantContext, branchId: string): string[] {
  const channels: string[] = [];
  if (can(ctx, "orders.view", { branchId })) channels.push(ordersChannel(ctx.orgId, branchId));
  if (can(ctx, "tickets.view", { branchId })) channels.push(ticketsChannel(ctx.orgId, branchId));
  return channels;
}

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
      const branchId = await readBranchId(request);
      const channels = branchId ? staffChannelsFor(ctx, branchId) : [];
      const live = "token" in tokenResult && !tokenResult.token.startsWith("memory-token-");
      return Response.json({ ...tokenResult, channels, live }, { headers: NO_STORE });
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
