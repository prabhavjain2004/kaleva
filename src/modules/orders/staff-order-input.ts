import { z } from "zod";
import { NAME_ERROR, PHONE_ERROR } from "./phone";

/**
 * What the staff "New order" screen sends (pure rules, no database): who the order is for and what is in it. The server validates
 * again and prices every line itself, so a price in here would be ignored.
 */
export const SERVICE_TYPES = ["dine_in", "walk_up", "takeaway"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

const cartLineSchema = z.object({
  itemId: z.string().max(64),
  variantId: z.string().max(64),
  quantity: z.number(),
  modifierIds: z.array(z.string().max(64)).max(40).optional(),
  note: z.string().max(1000).optional(),
});

export const staffOrderSchema = z
  .object({
    branchId: z.uuid(),
    serviceType: z.enum(SERVICE_TYPES),
    /** The table, for a table order. */
    tableId: z.uuid().optional(),
    /** Who the order is for. Optional: staff often just know the guest by face. */
    guestName: z
      .string()
      .trim()
      .max(40, NAME_ERROR)
      .refine((v) => v === "" || (v.length >= 2 && !/[<>\u0000-\u001F\u007F]/.test(v)), NAME_ERROR)
      .optional(),
    guestPhone: z.string().trim().max(25, PHONE_ERROR).optional(),
    cart: z.object({ lines: z.array(cartLineSchema).min(1, "Add at least one item.").max(60) }),
  })
  .refine((v) => v.serviceType !== "dine_in" || v.tableId, {
    message: "Choose a table.",
    path: ["tableId"],
  });
export type StaffOrderInput = z.input<typeof staffOrderSchema>;
