import type { Bps, Paise } from "@/lib/money";

/**
 * Shapes for the pricing engine (Tech_3.6). The engine is pure: the caller loads the effective menu
 * for an outlet once (`loadEffectiveMenu`, task 3.2.1) and hands it in with the cart and the outlet's
 * settings. Nothing here touches the database, so the browser can import the same function to show an
 * estimate. The server's result is the only one that counts (HLD_3.6.1).
 */

export type DietaryMark = "veg" | "non_veg" | "egg";

/**
 * One time window. `days` are ISO weekdays (1 = Monday ... 7 = Sunday). Minutes count from local
 * midnight. When `endMinute` is not after `startMinute` the window runs past midnight and the part
 * after midnight belongs to the next weekday ("Fri 6 pm to 2 am").
 */
export type ScheduleWindow = {
  days: readonly number[];
  startMinute: number;
  endMinute: number;
};

/**
 * A menu object (a category, or an item) may carry windows. No windows means always available.
 * An item is on the menu only while every set that applies to it (its own and its categories') matches.
 */
export type ScheduleSet = readonly ScheduleWindow[];

export type MenuModifier = {
  id: string;
  name: string;
  /** Extra price in paise, never negative. */
  priceDeltaPaise: Paise;
  available: boolean;
};

export type MenuModifierGroup = {
  id: string;
  name: string;
  /** At least this many choices. `minSelect >= 1` means customers must choose. */
  minSelect: number;
  /** At most this many choices. `null` means no limit. */
  maxSelect: number | null;
  modifiers: readonly MenuModifier[];
};

export type MenuVariant = {
  id: string;
  name: string;
  /** The effective price for this outlet, after any outlet override. */
  pricePaise: Paise;
  available: boolean;
};

export type MenuItem = {
  id: string;
  name: string;
  /** Published, and so are its categories. Draft items are never orderable (Tech_3.4.1). */
  published: boolean;
  /** Hidden for this outlet by an override. A hidden item behaves as if it did not exist. */
  hidden: boolean;
  /** False while sold out for this outlet. */
  available: boolean;
  /** Sets from the item and each of its categories. All must match `now`. */
  schedules: readonly ScheduleSet[];
  taxRateBps: Bps;
  stationKey: string;
  /** Minutes the dish usually takes, from the menu. Null or missing when the owner gave none (issue #78). */
  prepMinutes?: number | null;
  dietaryMark: DietaryMark;
  variants: readonly MenuVariant[];
  modifierGroups: readonly MenuModifierGroup[];
};

/** The menu as one outlet sees it. */
export type PricingMenu = {
  items: ReadonlyMap<string, MenuItem> | readonly MenuItem[];
};

export type PricingSettings = {
  /** IANA timezone of the outlet, used for schedules. */
  timezone: string;
  /** The outlet is inside its opening hours. */
  open: boolean;
  /** The "accept orders from customers" switch. */
  orderingEnabled: boolean;
  /** False when the scanned table is switched off. Leave undefined for staff-entered orders without a table. */
  tableEnabled?: boolean;
  /** Prices on the menu already include tax (Tech_6.1.3). */
  pricesIncludeTax: boolean;
  /** Service charge in basis points; 0 means none. */
  serviceChargeBps: Bps;
  /** Tax applies to the service charge too. Unreviewed by the accountant (HLD_6.1.3). */
  serviceChargeTaxable: boolean;
  /** Limits. Defaults apply when omitted. */
  limits?: Partial<CartLimits>;
};

export type CartLimits = {
  maxLines: number;
  maxQuantityPerLine: number;
  maxNoteLength: number;
};

export const DEFAULT_LIMITS: CartLimits = {
  maxLines: 50,
  maxQuantityPerLine: 20,
  maxNoteLength: 200,
};

export type CartLine = {
  itemId: string;
  variantId: string;
  quantity: number;
  /** Chosen extras. A modifier may appear once per line. */
  modifierIds?: readonly string[];
  note?: string;
  /**
   * The price per unit the customer was shown, in paise. Optional. The engine never uses it as a price;
   * if it differs from the true price the line is flagged `price_changed` so the interface can say so.
   */
  expectedUnitPaise?: Paise;
};

export type Cart = { lines: readonly CartLine[] };

export type IssueCode =
  | "cart_empty"
  | "too_many_lines"
  | "invalid_quantity"
  | "invalid_note"
  | "outlet_closed"
  | "ordering_off"
  | "table_off"
  | "item_unknown"
  | "item_sold_out"
  | "item_outside_hours"
  | "variant_unknown"
  | "variant_sold_out"
  | "extra_unknown"
  | "extra_duplicate"
  | "extra_sold_out"
  | "extras_too_few"
  | "extras_too_many"
  | "price_changed";

export type Issue = {
  code: IssueCode;
  /** Index of the cart line, absent for whole-cart issues. */
  lineIndex?: number;
  itemId?: string;
  groupId?: string;
  /** Plain words a customer or waiter can read (UX_0.1.4). */
  message: string;
};

export type PricedModifier = { id: string; name: string; pricePaise: Paise };

/** Everything an order line must remember, whatever happens to the menu later (HLD_3.6.2). */
export type PricedLine = {
  lineIndex: number;
  itemId: string;
  itemName: string;
  variantId: string;
  variantName: string;
  dietaryMark: DietaryMark;
  stationKey: string;
  /** The dish's preparation minutes when it was ordered, or null. A copy, so changing the menu later changes nothing (issue #78). */
  prepMinutes: number | null;
  /** Variant price. */
  unitPricePaise: Paise;
  modifiers: readonly PricedModifier[];
  /** Variant price plus extras, for one unit. */
  unitTotalPaise: Paise;
  quantity: number;
  note: string | null;
  /** unitTotalPaise x quantity. */
  lineAmountPaise: Paise;
  taxRateBps: Bps;
  /** Tax on this line, including its share of a taxable service charge. */
  taxPaise: Paise;
  /** The menu prices already included tax when this line was priced. */
  taxIncluded: boolean;
  serviceChargeSharePaise: Paise;
};

export type Totals = {
  subtotalPaise: Paise;
  serviceChargePaise: Paise;
  taxPaise: Paise;
  roundOffPaise: Paise;
  totalPaise: Paise;
  taxIncluded: boolean;
};

export type PricedCart = {
  /** True only when there are no issues: the cart can become an order. */
  ok: boolean;
  issues: readonly Issue[];
  /** Lines that could be priced. When `ok` is false these are for showing the customer what is wrong. */
  lines: readonly PricedLine[];
  totals: Totals;
};
