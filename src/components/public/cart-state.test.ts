import { describe, expect, it } from "vitest";
import { cartReducer, itemCount, toPricingCart, type CartEntry } from "./cart-state";

const add = (state: CartEntry[], extra: Partial<Omit<CartEntry, "id">> = {}) =>
  cartReducer(state, {
    type: "add",
    entry: { itemId: "tikka", variantId: "full", quantity: 1, modifierIds: [], note: "", ...extra },
  });

describe("cart (Tech_4.7.1)", () => {
  it("adds the same dish with the same choices to one line", () => {
    let s = add([]);
    s = add(s, { quantity: 2 });
    expect(s).toHaveLength(1);
    expect(s[0]?.quantity).toBe(3);
    // The order of extras and spaces around a note make no difference.
    s = add(s, { modifierIds: ["b", "a"], note: " less spicy " });
    s = add(s, { modifierIds: ["a", "b"], note: "less spicy" });
    expect(s).toHaveLength(2);
    expect(s[1]?.quantity).toBe(2);
  });
  it("keeps different sizes and notes apart", () => {
    let s = add([]);
    s = add(s, { variantId: "half" });
    s = add(s, { note: "no onion" });
    expect(s).toHaveLength(3);
  });
  it("changes and removes quantities, and never goes above the limit", () => {
    let s = add([], { quantity: 19 });
    s = add(s, { quantity: 5 });
    expect(s[0]?.quantity).toBe(20);
    const id = s[0]!.id;
    s = cartReducer(s, { type: "setQuantity", id, quantity: 4 });
    expect(itemCount(s)).toBe(4);
    s = cartReducer(s, { type: "setQuantity", id, quantity: 0 });
    expect(s).toEqual([]);
  });
  it("limits notes to 140 characters", () => {
    expect(add([], { note: "x".repeat(300) })[0]?.note).toHaveLength(140);
  });
  it("sends only ids, quantities and notes to the pricing function", () => {
    const s = add([], { modifierIds: ["m1"], note: "hot" });
    expect(toPricingCart(s)).toEqual({
      lines: [
        { itemId: "tikka", variantId: "full", quantity: 1, modifierIds: ["m1"], note: "hot" },
      ],
    });
    expect(JSON.stringify(toPricingCart(s))).not.toMatch(/price/i);
  });
  it("clears and replaces", () => {
    const s = add([]);
    expect(cartReducer(s, { type: "clear" })).toEqual([]);
    expect(cartReducer([], { type: "replace", entries: s })).toEqual(s);
  });
});
