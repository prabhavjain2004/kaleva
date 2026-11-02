import { orderEstimateMinutes } from "./prep-estimate";
import type { orderLines, orders } from "./schema";
import type { OrderStatusValue } from "./status";

/** What an order looks like to the people who placed it. Plain data, money in paise. No phone numbers ever appear here. */
export type OrderLineView = {
  itemName: string;
  variantName: string;
  dietaryMark: "veg" | "non_veg" | "egg";
  quantity: number;
  modifiers: { name: string; pricePaise: number }[];
  note: string | null;
  lineAmountPaise: number;
};

export type OrderView = {
  id: string;
  orderNumber: number;
  /** The small number a counter guest is called by, 1 to 999. Null for a table order. */
  tokenNumber: number | null;
  status: OrderStatusValue;
  /** Set when the restaurant declined the order and said why. */
  rejectedReason: string | null;
  /** ISO time. */
  placedAt: string;
  confirmationRequired: boolean;
  subtotalPaise: number;
  serviceChargePaise: number;
  taxPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  pricesIncludeTax: boolean;
  isTest: boolean;
  /** About how many minutes the order usually takes: the longest dish. Null when no dish has one (issue #78). */
  estimateMinutes: number | null;
  /** ISO time the restaurant confirmed it, which the guest's "usually ready" is counted from. Null until then. */
  confirmedAt: string | null;
  /** The kitchen has said the order is running late (issue #79). Guests are only told it is taking a little longer, never why. */
  delayed: boolean;
  lines: OrderLineView[];
  /** Who placed it. The person's own orders say "You"; others show a first name only. */
  placedBy: { name: string; mine: boolean };
};

export function toLineView(r: typeof orderLines.$inferSelect): OrderLineView {
  return {
    itemName: r.itemName,
    variantName: r.variantName,
    dietaryMark: r.dietaryMark as OrderLineView["dietaryMark"],
    quantity: r.quantity,
    modifiers: r.modifiers.map((m) => ({ name: m.name, pricePaise: m.pricePaise })),
    note: r.note,
    lineAmountPaise: r.lineAmountPaise,
  };
}

export function toOrderView(
  r: typeof orders.$inferSelect,
  lines: (typeof orderLines.$inferSelect)[],
  placedBy: { name: string; mine: boolean },
  confirmedAt: Date | null = null,
  delayed = false,
): OrderView {
  return {
    id: r.id,
    orderNumber: r.orderNumber,
    tokenNumber: r.tokenNumber,
    status: r.status as OrderStatusValue,
    rejectedReason: r.rejectedReason,
    placedAt: r.placedAt.toISOString(),
    confirmationRequired: r.confirmationRequired,
    subtotalPaise: r.subtotalPaise,
    serviceChargePaise: r.serviceChargePaise,
    taxPaise: r.taxPaise,
    roundOffPaise: r.roundOffPaise,
    totalPaise: r.totalPaise,
    pricesIncludeTax: r.pricesIncludeTax,
    isTest: r.isTest,
    estimateMinutes: orderEstimateMinutes(lines),
    confirmedAt: confirmedAt ? confirmedAt.toISOString() : null,
    delayed,
    lines: [...lines].sort((a, b) => a.lineNo - b.lineNo).map(toLineView),
    placedBy,
  };
}
