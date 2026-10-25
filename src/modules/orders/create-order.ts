import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { emitEvent } from "@/lib/outbox";
import type { PricedCart, PricingSettings } from "@/modules/pricing";
import { branchCounters, orderLines, orderStatusHistory, orders } from "./schema";
import { createTicketsForOrder } from "./tickets";

/** The next short order number for an outlet and business day. Numbers restart each day (Tech_4.7.3). */
export async function nextOrderNumber(
  tx: Tx,
  organizationId: string,
  branchId: string,
  date: string,
): Promise<number> {
  const [row] = await tx
    .insert(branchCounters)
    .values({ organizationId, branchId, businessDate: date, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [branchCounters.branchId, branchCounters.businessDate],
      set: { lastNumber: sql`${branchCounters.lastNumber} + 1` },
    })
    .returning({ n: branchCounters.lastNumber });
  if (!row) throw new Error("Order counter returned no row");
  return row.n;
}

export type NewOrder = {
  organizationId: string;
  branchId: string;
  tableId: string;
  tableSessionId: string;
  participantId: string;
  isTest: boolean;
  now: Date;
  businessDate: string;
  idempotencyKey: string;
  /** Where the order starts. Staff-placed orders start confirmed, because the staff member is the confirmation. */
  initialStatus: "pending_confirmation" | "confirmed";
  /** Who placed it, for the first status row. */
  placedBy: { type: "customer" | "staff"; id: string };
  /** Who confirmed it when it starts confirmed. */
  confirmedBy: { type: "staff" | "system"; id: string };
  confirmation: { required: boolean; timeoutMinutes: number };
  pricing: PricingSettings;
  priced: PricedCart;
};

/**
 * Stores a priced cart as an order (Tech_4.7.2): the order, its lines as they were, the kitchen tickets when it starts
 * confirmed, the status rows and the events. One place for customer and staff orders, so they cannot drift apart. The caller
 * has already checked the table, the session and the person, and runs this inside its own transaction.
 */
export async function insertOrder(
  tx: Tx,
  input: NewOrder,
): Promise<{ orderId: string; orderNumber: number }> {
  const { organizationId, branchId, tableId, now } = input;
  const number = await nextOrderNumber(tx, organizationId, branchId, input.businessDate);

  const [order] = await tx
    .insert(orders)
    .values({
      organizationId,
      branchId,
      tableSessionId: input.tableSessionId,
      tableId,
      participantId: input.participantId,
      orderNumber: number,
      businessDate: input.businessDate,
      status: input.initialStatus,
      statusChangedAt: now,
      confirmationRequired: input.confirmation.required,
      confirmationTimeoutMinutes: input.confirmation.timeoutMinutes,
      pricesIncludeTax: input.pricing.pricesIncludeTax,
      serviceChargeBps: input.pricing.serviceChargeBps,
      serviceChargeTaxable: input.pricing.serviceChargeTaxable,
      subtotalPaise: input.priced.totals.subtotalPaise,
      serviceChargePaise: input.priced.totals.serviceChargePaise,
      taxPaise: input.priced.totals.taxPaise,
      roundOffPaise: input.priced.totals.roundOffPaise,
      totalPaise: input.priced.totals.totalPaise,
      idempotencyKey: input.idempotencyKey,
      isTest: input.isTest,
      placedAt: now,
    })
    .returning({ id: orders.id });
  if (!order) throw new Error("Order insert returned no row");

  const insertedLines = await tx
    .insert(orderLines)
    .values(
      input.priced.lines.map((l, index) => ({
        organizationId,
        branchId,
        orderId: order.id,
        lineNo: index + 1,
        itemId: l.itemId,
        itemName: l.itemName,
        variantId: l.variantId,
        variantName: l.variantName,
        dietaryMark: l.dietaryMark,
        stationKey: l.stationKey,
        unitPricePaise: l.unitPricePaise,
        modifiers: l.modifiers.map((m) => ({
          id: m.id,
          name: m.name,
          pricePaise: m.pricePaise,
        })),
        unitTotalPaise: l.unitTotalPaise,
        quantity: l.quantity,
        note: l.note,
        lineAmountPaise: l.lineAmountPaise,
        taxRateBps: l.taxRateBps,
        taxPaise: l.taxPaise,
        taxIncluded: l.taxIncluded,
        serviceChargeSharePaise: l.serviceChargeSharePaise,
      })),
    )
    .returning();

  if (input.initialStatus === "confirmed") {
    await createTicketsForOrder(
      tx,
      { id: order.id, organizationId, branchId, orderNumber: number, tableId, isTest: input.isTest },
      insertedLines.map((l) => ({
        id: l.id,
        stationKey: l.stationKey,
        itemName: l.itemName,
        variantName: l.variantName,
        dietaryMark: l.dietaryMark,
        quantity: l.quantity,
        modifiers: l.modifiers,
        note: l.note,
      })),
    );
  }

  const history = [
    {
      organizationId,
      branchId,
      orderId: order.id,
      fromStatus: null,
      toStatus: "pending_confirmation",
      actorType: input.placedBy.type,
      actorId: input.placedBy.id,
      occurredAt: now,
    },
    ...(input.initialStatus === "confirmed"
      ? [
          {
            organizationId,
            branchId,
            orderId: order.id,
            fromStatus: "pending_confirmation",
            toStatus: "confirmed",
            actorType: input.confirmedBy.type,
            actorId: input.confirmedBy.id,
            occurredAt: now,
          },
        ]
      : []),
  ];
  await tx.insert(orderStatusHistory).values(history);

  const payload = {
    orderId: order.id,
    orderNumber: number,
    tableId,
    sessionId: input.tableSessionId,
    isTest: input.isTest,
  };
  await emitEvent(tx, {
    organizationId,
    branchId,
    type: "order.created",
    aggregateType: "order",
    aggregateId: order.id,
    payload,
  });
  if (input.initialStatus === "confirmed") {
    await emitEvent(tx, {
      organizationId,
      branchId,
      type: "order.confirmed",
      aggregateType: "order",
      aggregateId: order.id,
      payload: { ...payload, by: input.confirmedBy.id === "auto_accept" ? "auto_accept" : input.confirmedBy.type },
    });
  }
  return { orderId: order.id, orderNumber: number };
}
