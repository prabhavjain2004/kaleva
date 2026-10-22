import type { Cart } from "@/modules/pricing";

/**
 * The customer's cart (Tech_4.7.1). Plain data: dish, size and extras ids, quantities and notes. It holds no prices; prices on
 * screen are estimates from the shared pricing function and the server decides the real ones.
 */
export type CartEntry = {
  id: string;
  itemId: string;
  variantId: string;
  quantity: number;
  modifierIds: string[];
  note: string;
};

export const MAX_LINE_QUANTITY = 20;
export const MAX_NOTE = 140;

export type CartAction =
  | { type: "add"; entry: Omit<CartEntry, "id"> }
  | { type: "setQuantity"; id: string; quantity: number }
  | { type: "remove"; id: string }
  | { type: "clear" }
  | { type: "replace"; entries: CartEntry[] };

const keyOf = (e: Omit<CartEntry, "id" | "quantity">) =>
  [e.itemId, e.variantId, [...e.modifierIds].sort().join("+"), e.note.trim()].join("|");

let counter = 0;
const newId = () => `line-${Date.now().toString(36)}-${(counter += 1)}`;

export function cartReducer(state: CartEntry[], action: CartAction): CartEntry[] {
  switch (action.type) {
    case "add": {
      const entry = { ...action.entry, note: action.entry.note.trim().slice(0, MAX_NOTE) };
      // The same dish with the same choices adds to the existing line instead of making a second one.
      const same = state.find((e) => keyOf(e) === keyOf(entry));
      if (same) {
        return state.map((e) =>
          e.id === same.id
            ? { ...e, quantity: Math.min(MAX_LINE_QUANTITY, e.quantity + entry.quantity) }
            : e,
        );
      }
      return [
        ...state,
        {
          ...entry,
          id: newId(),
          quantity: Math.min(MAX_LINE_QUANTITY, Math.max(1, entry.quantity)),
        },
      ];
    }
    case "setQuantity":
      return action.quantity <= 0
        ? state.filter((e) => e.id !== action.id)
        : state.map((e) =>
            e.id === action.id
              ? { ...e, quantity: Math.min(MAX_LINE_QUANTITY, action.quantity) }
              : e,
          );
    case "remove":
      return state.filter((e) => e.id !== action.id);
    case "clear":
      return [];
    case "replace":
      return action.entries;
  }
}

export function toPricingCart(entries: readonly CartEntry[]): Cart {
  return {
    lines: entries.map((e) => ({
      itemId: e.itemId,
      variantId: e.variantId,
      quantity: e.quantity,
      modifierIds: e.modifierIds,
      ...(e.note.trim() ? { note: e.note.trim() } : {}),
    })),
  };
}

export const itemCount = (entries: readonly CartEntry[]): number =>
  entries.reduce((n, e) => n + e.quantity, 0);

/* ---------- Backup in the browser ---------- */

const STORAGE_VERSION = 1;
const storageKey = (tableId: string) => `kaleva-cart:${STORAGE_VERSION}:${tableId}`;

export function loadCart(tableId: string): CartEntry[] {
  try {
    const raw = window.localStorage.getItem(storageKey(tableId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is CartEntry =>
        !!e &&
        typeof e.id === "string" &&
        typeof e.itemId === "string" &&
        typeof e.variantId === "string" &&
        Number.isInteger(e.quantity) &&
        Array.isArray(e.modifierIds) &&
        typeof e.note === "string",
    );
  } catch {
    return [];
  }
}

export function saveCart(tableId: string, entries: readonly CartEntry[]): void {
  try {
    if (entries.length === 0) window.localStorage.removeItem(storageKey(tableId));
    else window.localStorage.setItem(storageKey(tableId), JSON.stringify(entries));
  } catch {
    // Private browsing or a full store: the cart still works in memory.
  }
}
