import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { assertBranchVisible, currentBusinessDate } from "@/modules/tenancy";
import { stations } from "@/modules/stations/schema";
import { tables } from "@/modules/tables/schema";
import { orderLines, orders, preparationTickets, sessionParticipants, ticketFlags, ticketItems } from "./schema";
import type { OrderStatusValue } from "./status";

const ACTIVE_STATUSES = ["pending_confirmation", "confirmed", "in_preparation", "ready"] as const;
/** More than a busy outlet places in a day, so the board is never silently cut short. */
const BOARD_LIMIT = 300;

export type BoardOrderLineView = {
  id: string;
  /** What staff edit and re-price an order by (Tech_5.2.2). Null once the dish has been deleted from the menu. */
  itemId: string | null;
  variantId: string | null;
  itemName: string;
  variantName: string;
  dietaryMark: string;
  quantity: number;
  modifiers: { id: string; name: string; pricePaise: number }[];
  note: string | null;
  unitTotalPaise: number;
  lineAmountPaise: number;
};

export type BoardOrderView = {
  id: string;
  orderNumber: number;
  /** The number a counter guest is called by. Null for a table order. */
  tokenNumber: number | null;
  status: OrderStatusValue;
  /** Where it is going: a table, a walk-up guest or a takeaway. */
  kind: "table" | "walk_up" | "takeaway";
  tableId: string;
  tableLabel: string;
  participantName: string;
  placedAt: string;
  statusChangedAt: string;
  confirmationRequired: boolean;
  confirmationTimeoutMinutes: number;
  rejectedReason: string | null;
  lines: BoardOrderLineView[];
  subtotalPaise: number;
  totalPaise: number;
  /** One entry per counter that makes part of the order, with where that part is. */
  stations: { name: string; status: string }[];
  /** A ticket the kitchen took back is being made again (issue #79). */
  backInKitchen: boolean;
  /** Why the kitchen says the order is running late, while it is (issue #79). */
  delayReason: string | null;
  /** Dishes the kitchen cannot make and nobody has decided about yet (issue #79). */
  cannotMake: { flagId: string; itemName: string; reason: string }[];
  isTest: boolean;
};

export type OrderBoardView = {
  /** The business day these orders belong to, YYYY-MM-DD. */
  businessDate: string;
  /** How many of them were placed on that business day. Older orders still open are listed but not counted. */
  todayCount: number;
  orders: BoardOrderView[];
};

/**
 * Every order the outlet is working on, plus everything placed today, newest first (UX_5.2, UX_5.4.2). The Orders screen
 * groups it by progress so staff see waiting, cooking, ready and finished orders in one place. Orders from an earlier day are
 * listed only while they are still open, so nothing stuck is hidden.
 */
export const listBranchOrders = defineService(
  "orders.listBranchOrders",
  async (ctx: TenantContext, branchId: string): Promise<OrderBoardView> => {
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (!can(ctx, "orders.view", { branchId })) {
        throw AppError.forbidden("You do not have permission to view orders.");
      }

      const today = await currentBusinessDate(tx, branchId);
      const rows = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.branchId, branchId),
            or(eq(orders.businessDate, today), inArray(orders.status, [...ACTIVE_STATUSES])),
          ),
        )
        .orderBy(desc(orders.placedAt))
        .limit(BOARD_LIMIT);
      if (rows.length === 0) return { businessDate: today, todayCount: 0, orders: [] };

      const orderIds = rows.map((o) => o.id);
      const tableIds = [...new Set(rows.map((o) => o.tableId))];
      const participantIds = [...new Set(rows.map((o) => o.participantId))];

      const [lineRows, ticketRows, stationRows, tableRows, participantRows] = await Promise.all([
        tx.select().from(orderLines).where(inArray(orderLines.orderId, orderIds)),
        tx
          .select({
            orderId: preparationTickets.orderId,
            stationId: preparationTickets.stationId,
            stationKey: preparationTickets.stationKey,
            status: preparationTickets.status,
            id: preparationTickets.id,
            recalledAt: preparationTickets.recalledAt,
          })
          .from(preparationTickets)
          .where(inArray(preparationTickets.orderId, orderIds)),
        tx
          .select({ id: stations.id, name: stations.name })
          .from(stations)
          .where(eq(stations.branchId, branchId)),
        tx
          .select({ id: tables.id, label: tables.label, kind: tables.kind })
          .from(tables)
          .where(inArray(tables.id, tableIds)),
        tx
          .select({ id: sessionParticipants.id, name: sessionParticipants.displayName })
          .from(sessionParticipants)
          .where(inArray(sessionParticipants.id, participantIds)),
      ]);

      const stationName = new Map(stationRows.map((st) => [st.id, st.name]));
      const tableById = new Map(tableRows.map((t) => [t.id, t]));
      const participantById = new Map(participantRows.map((p) => [p.id, p.name]));
      const group = <T extends { orderId: string }>(list: T[]) => {
        const map = new Map<string, T[]>();
        for (const row of list) map.set(row.orderId, [...(map.get(row.orderId) ?? []), row]);
        return map;
      };
      const linesByOrder = group(lineRows);
      const ticketsByOrder = group(ticketRows);
      // What the kitchen has said about these orders' tickets and nobody has settled yet (issue #79).
      const ticketIds = ticketRows.map((t) => t.id);
      const flagRows =
        ticketIds.length > 0
          ? await tx
              .select({ flag: ticketFlags, itemName: ticketItems.itemName })
              .from(ticketFlags)
              .leftJoin(ticketItems, eq(ticketItems.id, ticketFlags.ticketItemId))
              .where(and(inArray(ticketFlags.ticketId, ticketIds), isNull(ticketFlags.resolvedAt)))
          : [];
      const ticketById = new Map(ticketRows.map((t) => [t.id, t]));

      return {
        businessDate: today,
        todayCount: rows.filter((o) => o.businessDate === today).length,
        orders: rows.map((o): BoardOrderView => {
          const table = tableById.get(o.tableId);
          return {
            id: o.id,
            orderNumber: o.orderNumber,
            tokenNumber: o.tokenNumber,
            status: o.status as OrderStatusValue,
            kind: table?.kind === "walk_up" || table?.kind === "takeaway" ? table.kind : "table",
            tableId: o.tableId,
            tableLabel: table?.label ?? "Table",
            participantName: participantById.get(o.participantId) ?? "Guest",
            placedAt: o.placedAt.toISOString(),
            statusChangedAt: o.statusChangedAt.toISOString(),
            confirmationRequired: o.confirmationRequired,
            confirmationTimeoutMinutes: o.confirmationTimeoutMinutes,
            rejectedReason: o.rejectedReason,
            lines: [...(linesByOrder.get(o.id) ?? [])]
              .sort((a, b) => a.lineNo - b.lineNo)
              .map((l) => ({
                id: l.id,
                itemId: l.itemId,
                variantId: l.variantId,
                itemName: l.itemName,
                variantName: l.variantName,
                dietaryMark: l.dietaryMark,
                quantity: l.quantity,
                modifiers: l.modifiers ?? [],
                note: l.note,
                unitTotalPaise: l.unitTotalPaise,
                lineAmountPaise: l.lineAmountPaise,
              })),
            subtotalPaise: o.subtotalPaise,
            totalPaise: o.totalPaise,
            stations: (ticketsByOrder.get(o.id) ?? []).map((t) => ({
              name: (t.stationId ? stationName.get(t.stationId) : undefined) ?? t.stationKey,
              status: t.status,
            })),
            backInKitchen: (ticketsByOrder.get(o.id) ?? []).some((t) => t.recalledAt !== null && t.status === "preparing"),
            delayReason:
              flagRows.find(
                (f) =>
                  f.flag.kind === "delay" &&
                  ticketById.get(f.flag.ticketId)?.orderId === o.id &&
                  ["queued", "accepted", "preparing"].includes(ticketById.get(f.flag.ticketId)?.status ?? ""),
              )?.flag.reason ?? null,
            cannotMake: flagRows
              .filter((f) => f.flag.kind === "cannot_make" && ticketById.get(f.flag.ticketId)?.orderId === o.id && ticketById.get(f.flag.ticketId)?.status !== "cancelled")
              .map((f) => ({ flagId: f.flag.id, itemName: f.itemName ?? "A dish", reason: f.flag.reason })),
            isTest: o.isTest,
          };
        }),
      };
    });
  },
);
