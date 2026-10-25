import { describe, expect, it } from "vitest";
import { SERVICE_TYPES, staffOrderSchema } from "./staff-order-input";

const branchId = "0b4f0d52-3b49-4a39-9d44-2c5c4a0d1a11";
const tableId = "7f3c2a10-5b1e-4f5e-8f55-0e6f3c1b2d22";
const line = { itemId: "item-1", variantId: "variant-1", quantity: 2 };

describe("staff order input", () => {
  it("offers a table, a walk-up guest and takeaway", () => {
    expect([...SERVICE_TYPES]).toEqual(["dine_in", "walk_up", "takeaway"]);
  });

  it("accepts a table order, a walk-up order and a takeaway order", () => {
    expect(
      staffOrderSchema.safeParse({ branchId, serviceType: "dine_in", tableId, cart: { lines: [line] } })
        .success,
    ).toBe(true);
    for (const serviceType of ["walk_up", "takeaway"]) {
      expect(
        staffOrderSchema.safeParse({ branchId, serviceType, cart: { lines: [line] } }).success,
      ).toBe(true);
    }
  });

  it("asks for a table when the order is for a table", () => {
    const r = staffOrderSchema.safeParse({ branchId, serviceType: "dine_in", cart: { lines: [line] } });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.path).toEqual(["tableId"]);
  });

  it("refuses an empty order", () => {
    expect(
      staffOrderSchema.safeParse({ branchId, serviceType: "takeaway", cart: { lines: [] } }).success,
    ).toBe(false);
  });

  it("takes an optional guest name of 2 to 40 plain characters", () => {
    const base = { branchId, serviceType: "walk_up", cart: { lines: [line] } };
    expect(staffOrderSchema.safeParse({ ...base, guestName: "" }).success).toBe(true);
    expect(staffOrderSchema.safeParse({ ...base, guestName: "Ravi" }).success).toBe(true);
    expect(staffOrderSchema.safeParse({ ...base, guestName: "R" }).success).toBe(false);
    expect(staffOrderSchema.safeParse({ ...base, guestName: "<b>Ravi</b>" }).success).toBe(false);
    expect(staffOrderSchema.safeParse({ ...base, guestName: "x".repeat(41) }).success).toBe(false);
  });

  it("does not accept a type it does not know, or an outlet that is not an id", () => {
    expect(
      staffOrderSchema.safeParse({ branchId, serviceType: "delivery", cart: { lines: [line] } }).success,
    ).toBe(false);
    expect(
      staffOrderSchema.safeParse({ branchId: "nope", serviceType: "takeaway", cart: { lines: [line] } })
        .success,
    ).toBe(false);
  });
});
