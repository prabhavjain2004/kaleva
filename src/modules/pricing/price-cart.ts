import { allocate, extractInclusiveTax, mulBps, mulQty, roundOffToRupee } from "@/lib/money";
import { schedulesActive } from "./schedule";
import {
  DEFAULT_LIMITS,
  type Cart,
  type CartLimits,
  type CartLine,
  type Issue,
  type MenuItem,
  type PricedCart,
  type PricedLine,
  type PricedModifier,
  type PricingMenu,
  type PricingSettings,
  type Totals,
} from "./types";

/**
 * The one pricing function (Tech_3.6.1, HLD_3.6.1). It validates a cart against the effective menu and
 * produces priced lines and totals. It never reads a price from the cart: the menu is the only source,
 * so a tampered price can only ever produce the true price or an issue.
 *
 * Calculation order follows Tech_6.1.2 without discounts, which Phase 6 adds on the bill:
 *  1. line amount = (variant price + extras) x quantity
 *  2. service charge = rate x subtotal, shared across lines in proportion to line amount
 *     (largest remainder, so the shares add up exactly)
 *  3. tax per line, rounded to paise then summed: on the line amount (plus its share of the charge
 *     when the charge is taxable). When prices include tax, the tax inside the price is extracted
 *     (Tech_6.1.3) and only a taxable charge adds tax on top.
 *  4. round-off brings the total to the nearest rupee, shown separately.
 *
 * PROPOSED, unreviewed by an accountant (HLD_6.1.3): the service charge base is the subtotal as shown
 * to the customer, and the charge is always added on top of the prices.
 */

const CONTROL_CHARS = new RegExp("[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029]");

function indexItems(menu: PricingMenu): ReadonlyMap<string, MenuItem> {
  if (menu.items instanceof Map) return menu.items;
  const map = new Map<string, MenuItem>();
  for (const item of menu.items as readonly MenuItem[]) map.set(item.id, item);
  return map;
}

function limitsOf(settings: PricingSettings): CartLimits {
  return { ...DEFAULT_LIMITS, ...settings.limits };
}

const EMPTY_TOTALS = (taxIncluded: boolean): Totals => ({
  subtotalPaise: 0,
  serviceChargePaise: 0,
  taxPaise: 0,
  roundOffPaise: 0,
  totalPaise: 0,
  taxIncluded,
});

type Resolved = Omit<PricedLine, "taxPaise" | "serviceChargeSharePaise" | "taxIncluded">;

function validateLine(
  line: CartLine,
  lineIndex: number,
  item: MenuItem | undefined,
  settings: PricingSettings,
  now: Date,
  limits: CartLimits,
  issues: Issue[],
): Resolved | null {
  const push = (code: Issue["code"], message: string, extra: Partial<Issue> = {}) =>
    issues.push({ code, lineIndex, itemId: line.itemId, message, ...extra });

  const quantityOk =
    Number.isSafeInteger(line.quantity) &&
    line.quantity >= 1 &&
    line.quantity <= limits.maxQuantityPerLine;
  if (!quantityOk) {
    push("invalid_quantity", `Choose between 1 and ${limits.maxQuantityPerLine} of each dish.`);
  }

  let note: string | null = null;
  if (line.note !== undefined && line.note !== null) {
    const trimmed = typeof line.note === "string" ? line.note.trim() : "";
    if (
      typeof line.note !== "string" ||
      trimmed.length > limits.maxNoteLength ||
      CONTROL_CHARS.test(trimmed)
    ) {
      push(
        "invalid_note",
        `Keep the note to plain text, up to ${limits.maxNoteLength} characters.`,
      );
    } else if (trimmed) {
      note = trimmed;
    }
  }

  // Hidden, draft and unknown items look the same to the caller: they are not on this menu.
  if (!item || !item.published || item.hidden) {
    push("item_unknown", "That dish is not on the menu any more.");
    return null;
  }
  if (!schedulesActive(item.schedules, now, settings.timezone)) {
    push("item_outside_hours", `${item.name} is not served at this time.`);
  }
  if (!item.available) push("item_sold_out", `${item.name} is sold out.`);

  const variant = item.variants.find((v) => v.id === line.variantId);
  if (!variant) {
    push("variant_unknown", `Choose a size for ${item.name}.`);
    return null;
  }
  if (!variant.available) push("variant_sold_out", `${item.name} (${variant.name}) is sold out.`);

  const chosen = line.modifierIds ?? [];
  const seen = new Set<string>();
  const modifiers: PricedModifier[] = [];
  const countByGroup = new Map<string, number>();
  for (const modifierId of chosen) {
    if (seen.has(modifierId)) {
      push("extra_duplicate", "Each extra can be chosen once.");
      continue;
    }
    seen.add(modifierId);
    let found: {
      groupId: string;
      name: string;
      priceDeltaPaise: number;
      available: boolean;
    } | null = null;
    for (const group of item.modifierGroups) {
      const m = group.modifiers.find((x) => x.id === modifierId);
      if (m) {
        found = {
          groupId: group.id,
          name: m.name,
          priceDeltaPaise: m.priceDeltaPaise,
          available: m.available,
        };
        break;
      }
    }
    if (!found) {
      push("extra_unknown", `One of the extras for ${item.name} is not available any more.`);
      continue;
    }
    if (!found.available)
      push("extra_sold_out", `${found.name} is sold out.`, { groupId: found.groupId });
    countByGroup.set(found.groupId, (countByGroup.get(found.groupId) ?? 0) + 1);
    modifiers.push({ id: modifierId, name: found.name, pricePaise: found.priceDeltaPaise });
  }

  for (const group of item.modifierGroups) {
    const count = countByGroup.get(group.id) ?? 0;
    if (count < group.minSelect) {
      push(
        "extras_too_few",
        group.minSelect === 1
          ? `Choose one from ${group.name} for ${item.name}.`
          : `Choose at least ${group.minSelect} from ${group.name} for ${item.name}.`,
        { groupId: group.id },
      );
    }
    if (group.maxSelect !== null && count > group.maxSelect) {
      push(
        "extras_too_many",
        `Choose up to ${group.maxSelect} from ${group.name} for ${item.name}.`,
        {
          groupId: group.id,
        },
      );
    }
  }

  // A line with a real item and size is priced even when it has issues, so the customer can see what
  // it would cost while the issue is explained.
  const unitTotal = modifiers.reduce((sum, m) => sum + m.pricePaise, variant.pricePaise);
  if (line.expectedUnitPaise !== undefined && line.expectedUnitPaise !== unitTotal) {
    push("price_changed", `The price of ${item.name} has changed. Please check your order.`);
  }
  // A quantity outside the limits was reported above. It is never multiplied, so nothing can overflow.
  if (!quantityOk) return null;

  return {
    lineIndex,
    itemId: item.id,
    itemName: item.name,
    variantId: variant.id,
    variantName: variant.name,
    dietaryMark: item.dietaryMark,
    stationKey: item.stationKey,
    prepMinutes: item.prepMinutes ?? null,
    unitPricePaise: variant.pricePaise,
    modifiers,
    unitTotalPaise: unitTotal,
    quantity: line.quantity,
    note,
    lineAmountPaise: mulQty(unitTotal, line.quantity),
    taxRateBps: item.taxRateBps,
  };
}

/**
 * Prices a cart. Pure and deterministic: the same inputs always give the same result, and the cart
 * is never mutated. `ok` is true only when there are no issues.
 */
export function priceCart(
  cart: Cart,
  menu: PricingMenu,
  settings: PricingSettings,
  now: Date,
): PricedCart {
  const limits = limitsOf(settings);
  const items = indexItems(menu);
  const issues: Issue[] = [];

  if (!settings.open) issues.push({ code: "outlet_closed", message: "We are closed right now." });
  if (!settings.orderingEnabled) {
    issues.push({
      code: "ordering_off",
      message: "This restaurant is not taking orders from phones right now.",
    });
  }
  if (settings.tableEnabled === false) {
    issues.push({
      code: "table_off",
      message: "This table is not taking orders. Please ask a member of staff.",
    });
  }
  if (cart.lines.length === 0) {
    issues.push({ code: "cart_empty", message: "Your order is empty." });
  }
  const lines =
    cart.lines.length > limits.maxLines ? cart.lines.slice(0, limits.maxLines) : cart.lines;
  if (cart.lines.length > limits.maxLines) {
    issues.push({
      code: "too_many_lines",
      message: `An order can have up to ${limits.maxLines} dishes.`,
    });
  }

  const resolved: Resolved[] = [];
  lines.forEach((line, index) => {
    const r = validateLine(line, index, items.get(line.itemId), settings, now, limits, issues);
    if (r) resolved.push(r);
  });

  if (resolved.length === 0) {
    return { ok: false, issues, lines: [], totals: EMPTY_TOTALS(settings.pricesIncludeTax) };
  }

  const subtotal = resolved.reduce((s, l) => s + l.lineAmountPaise, 0);
  const serviceCharge =
    settings.serviceChargeBps > 0 ? mulBps(subtotal, settings.serviceChargeBps) : 0;
  const shares =
    serviceCharge > 0
      ? allocate(
          serviceCharge,
          resolved.map((l) => l.lineAmountPaise),
        )
      : resolved.map(() => 0);

  const priced: PricedLine[] = resolved.map((l, i) => {
    const share = shares[i] ?? 0;
    const taxableCharge = settings.serviceChargeTaxable ? share : 0;
    const tax = settings.pricesIncludeTax
      ? extractInclusiveTax(l.lineAmountPaise, l.taxRateBps).tax +
        mulBps(taxableCharge, l.taxRateBps)
      : mulBps(l.lineAmountPaise + taxableCharge, l.taxRateBps);
    return {
      ...l,
      taxPaise: tax,
      serviceChargeSharePaise: share,
      taxIncluded: settings.pricesIncludeTax,
    };
  });

  const taxTotal = priced.reduce((s, l) => s + l.taxPaise, 0);
  // Included tax is already inside the subtotal; excluded tax is added on top.
  const includedTax = settings.pricesIncludeTax
    ? priced.reduce((s, l) => s + extractInclusiveTax(l.lineAmountPaise, l.taxRateBps).tax, 0)
    : 0;
  const beforeRound = subtotal + serviceCharge + (taxTotal - includedTax);
  const roundOff = roundOffToRupee(beforeRound);

  return {
    ok: issues.length === 0,
    issues,
    lines: priced,
    totals: {
      subtotalPaise: subtotal,
      serviceChargePaise: serviceCharge,
      taxPaise: taxTotal,
      roundOffPaise: roundOff,
      totalPaise: beforeRound + roundOff,
      taxIncluded: settings.pricesIncludeTax,
    },
  };
}
