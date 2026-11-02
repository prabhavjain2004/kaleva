import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { emitEvent } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { collectSessionBillTx, type CollectPayment } from "@/modules/billing";
import { tables } from "@/modules/tables/schema";
import { assertBranchVisible } from "@/modules/tenancy";
import { STAFF_ORDER_NAME } from "./service-point";
import {
  orderLines,
  orders,
  preparationTickets,
  sessionParticipants,
  tableSessions,
  ticketStatusHistory,
} from "./schema";
import { TOKEN_HOLDING_STATUSES } from "./token";
import { transitionOrder } from "./transition";
import { toLineView, type OrderLineView } from "./views";

/**
 * The counter board (counter-service.md D6, D7). Orders from the Counter QR and orders staff take for a walk-up or takeaway guest
 * show here, each with a small token. An order has two steps only: **Ready**, then **Collected**. Collecting an order takes the
 * payment, closes the guest's session and gives the invoice number, so there is nothing else to tap.
 */
export type CounterCardView = {
  orderId: string;
  /** The small number the guest is called by, 1 to 999. */
  token: number;
  kind: "walk_up" | "takeaway";
  /** Who the order is for, when a name is known. */
  guestName: string | null;
  placedAt: string;
  totalPaise: number;
  lines: OrderLineView[];
  isTest: boolean;
};

export type CounterBoardView = {
  /** Orders being made, oldest first. */
  making: CounterCardView[];
  /** Orders waiting to be collected, oldest first. */
  ready: CounterCardView[];
};

const COUNTER_KINDS = ["walk_up", "takeaway"] as const;

/** Anyone who takes counter orders, makes the food or takes the money may work the board. */
function requireCounterAccess(ctx: TenantContext, branchId: string): void {
  const ok = (["orders.create", "tickets.update", "payments.record"] as const).some((permission) =>
    can(ctx, permission, { branchId }),
  );
  if (!ok) {
    throw AppError.forbidden(
      "You do not have access to the counter. Ask an Admin to update your access level.",
    );
  }
}

export const getCounterBoard = defineService(
  "orders.getCounterBoard",
  async (ctx: TenantContext, branchId: string): Promise<CounterBoardView> => {
    requireCounterAccess(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select({
          order: orders,
          kind: tables.kind,
          guest: sessionParticipants.displayName,
        })
        .from(orders)
        .innerJoin(tables, eq(tables.id, orders.tableId))
        .innerJoin(sessionParticipants, eq(sessionParticipants.id, orders.participantId))
        .where(
          and(
            eq(orders.branchId, branchId),
            inArray(tables.kind, [...COUNTER_KINDS]),
            inArray(orders.status, [...TOKEN_HOLDING_STATUSES]),
          ),
        )
        .orderBy(asc(orders.placedAt));
      const ids = rows.map((r) => r.order.id);
      const lines = ids.length > 0 ? await tx.select().from(orderLines).where(inArray(orderLines.orderId, ids)) : [];
      const linesByOrder = new Map<string, typeof lines>();
      for (const line of lines) {
        const list = linesByOrder.get(line.orderId) ?? [];
        list.push(line);
        linesByOrder.set(line.orderId, list);
      }
      const board: CounterBoardView = { making: [], ready: [] };
      for (const { order, kind, guest } of rows) {
        // An order without a token cannot be called out; it only happens for rows made before tokens existed.
        if (order.tokenNumber === null) continue;
        const card: CounterCardView = {
          orderId: order.id,
          token: order.tokenNumber,
          kind: kind as CounterCardView["kind"],
          guestName: guest && guest !== STAFF_ORDER_NAME ? guest : null,
          placedAt: order.placedAt.toISOString(),
          totalPaise: order.totalPaise,
          lines: (linesByOrder.get(order.id) ?? []).sort((a, b) => a.lineNo - b.lineNo).map(toLineView),
          isTest: order.isTest,
        };
        (order.status === "ready" ? board.ready : board.making).push(card);
      }
      return board;
    });
  },
);

/** Loads and locks a counter order, and checks the caller may work the counter of its outlet. */
async function lockCounterOrder(
  tx: Parameters<Parameters<typeof forTenant>[1]>[0],
  ctx: TenantContext,
  orderId: string,
) {
  const [row] = await tx
    .select({ order: orders, kind: tables.kind })
    .from(orders)
    .innerJoin(tables, eq(tables.id, orders.tableId))
    .where(eq(orders.id, orderId))
    .for("update", { of: orders })
    .limit(1);
  if (!row) throw AppError.notFound("We could not find that order.");
  requireCounterAccess(ctx, row.order.branchId);
  await assertBranchVisible(tx, row.order.branchId);
  if (!COUNTER_KINDS.includes(row.kind as (typeof COUNTER_KINDS)[number])) {
    throw AppError.rule("This is a table order. Use the kitchen screen for it.");
  }
  return row.order;
}

export const markCounterOrderReady = defineService(
  "orders.markCounterOrderReady",
  async (ctx: TenantContext, orderId: string): Promise<{ orderId: string; status: "ready" }> => {
    return forTenant(ctx, async (tx) => {
      const order = await lockCounterOrder(tx, ctx, orderId);
      if (order.status === "ready") return { orderId, status: "ready" };
      if (order.status !== "confirmed" && order.status !== "in_preparation") {
        throw AppError.rule("This order cannot be marked ready any more.");
      }

      // Every kitchen ticket of the order is ready with it, so the kitchen screen never shows an order that is already out.
      const now = new Date();
      const tickets = await tx
        .select()
        .from(preparationTickets)
        .where(
          and(
            eq(preparationTickets.orderId, orderId),
            ne(preparationTickets.status, "ready"),
            ne(preparationTickets.status, "cancelled"),
          ),
        )
        .for("update");
      for (const ticket of tickets) {
        await tx
          .update(preparationTickets)
          .set({ status: "ready", readyAt: now, updatedAt: now })
          .where(eq(preparationTickets.id, ticket.id));
        await tx.insert(ticketStatusHistory).values({
          organizationId: ticket.organizationId,
          branchId: ticket.branchId,
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "ready",
          actorType: "staff",
          actorId: ctx.userId,
          occurredAt: now,
        });
        await emitEvent(tx, {
          organizationId: ticket.organizationId,
          branchId: ticket.branchId,
          type: "ticket.ready",
          aggregateType: "ticket",
          aggregateId: ticket.id,
          payload: {
            ticketId: ticket.id,
            orderId,
            orderNumber: ticket.orderNumber,
            stationId: ticket.stationId,
            fromStatus: ticket.status,
            toStatus: "ready",
            isTest: ticket.isTest,
          },
        });
      }

      await transitionOrder(tx, orderId, "ready", { actorType: "staff", actorId: ctx.userId });
      await audit(tx, {
        organizationId: order.organizationId,
        branchId: order.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "order.counter_ready",
        entity: { type: "order", id: orderId },
        after: { token: order.tokenNumber },
        requestId: ctx.requestId ?? null,
      });
      return { orderId, status: "ready" };
    });
  },
);

export type CollectedView = {
  orderId: string;
  status: "collected";
  paidPaise: number;
  invoiceNumber: string | null;
};

export const markCounterOrderCollected = defineService(
  "orders.markCounterOrderCollected",
  async (ctx: TenantContext, orderId: string, how?: CollectPayment): Promise<CollectedView> => {
    return forTenant(ctx, async (tx) => {
      const order = await lockCounterOrder(tx, ctx, orderId);
      // Taking the money is part of handing the order over, so the person needs to be allowed to do either.
      if (!can(ctx, "orders.create", { branchId: order.branchId }) && !can(ctx, "payments.record", { branchId: order.branchId })) {
        throw AppError.forbidden("You do not have access to hand over and take payment. Ask an Admin to update your access level.");
      }
      if (order.status === "served" || order.status === "settled") {
        return { orderId, status: "collected", paidPaise: order.totalPaise, invoiceNumber: null };
      }
      if (order.status !== "ready") throw AppError.rule("Mark the order ready before it is collected.");

      const now = new Date();
      await transitionOrder(tx, orderId, "served", { actorType: "staff", actorId: ctx.userId });
      await tx
        .update(preparationTickets)
        .set({ servedAt: now, updatedAt: now })
        .where(eq(preparationTickets.orderId, orderId));

      const paid = await collectSessionBillTx(tx, { type: "staff", userId: ctx.userId }, order.tableSessionId, how);
      if (!paid) {
        // Nothing to pay (an order of zero rupees): the guest's session simply closes.
        await tx
          .update(tableSessions)
          .set({ status: "closed", closeReason: "no_billable_orders", closedAt: now, closedBy: ctx.userId, updatedAt: now })
          .where(eq(tableSessions.id, order.tableSessionId));
        await transitionOrder(tx, orderId, "settled", { actorType: "staff", actorId: ctx.userId });
      }
      await audit(tx, {
        organizationId: order.organizationId,
        branchId: order.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "order.counter_collected",
        entity: { type: "order", id: orderId },
        after: {
          token: order.tokenNumber,
          totalPaise: order.totalPaise,
          invoiceNumber: paid?.invoiceNumber ?? null,
          method: how?.method ?? "other",
        },
        requestId: ctx.requestId ?? null,
      });
      return {
        orderId,
        status: "collected",
        paidPaise: paid?.paidPaise ?? 0,
        invoiceNumber: paid?.invoiceNumber ?? null,
      };
    });
  },
);
