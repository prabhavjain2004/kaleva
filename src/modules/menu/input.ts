import { z } from "zod";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/id";

/** Longest price a person can type: ₹10,00,000.00 in paise. */
export const MAX_PRICE_PAISE = 100_000_000;
export const MAX_VARIANTS = 12;
export const MAX_MODIFIERS_PER_GROUP = 40;

export const DIETARY_MARK_VALUES = ["veg", "non_veg", "egg"] as const;

const uuid = z.string().refine(isUuid, "That is not a valid reference.");

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .nullish()
    .transform((v) => (v ? v : null));

export const nameField = (what: string, max: number) =>
  z.string().trim().min(1, `Give ${what} a name.`).max(max, `Keep the name to ${max} characters.`);

const paiseField = z
  .number({ error: "Enter a price." })
  .int("Enter a price in rupees and paise.")
  .min(0, "A price cannot be negative.")
  .max(MAX_PRICE_PAISE, "That price is too high.");

export const stationKeyField = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_]{0,23}$/, "Choose one of your kitchen counters.");

export const categoryInputSchema = z.object({
  name: nameField("the category", 80),
  /** A category may sit under one parent (one level of subcategories). */
  parentId: uuid.nullish().transform((v) => v ?? null),
});

export const variantInputSchema = z.object({
  /** Present when the size already exists. */
  id: uuid.optional(),
  name: nameField("the size", 60),
  pricePaise: paiseField,
  available: z.boolean().default(true),
});
export type VariantInput = z.infer<typeof variantInputSchema>;

export const itemFieldsSchema = z.object({
  categoryId: uuid,
  name: nameField("the dish", 120),
  description: optionalText(500, "Keep the description to 500 characters."),
  dietaryMark: z.enum(DIETARY_MARK_VALUES, { error: "Choose veg, non-veg or egg." }),
  spiceLevel: z
    .number()
    .int()
    .min(0)
    .max(3)
    .nullish()
    .transform((v) => v ?? null),
  allergens: optionalText(200, "Keep the allergen note to 200 characters."),
  prepMinutes: z
    .number()
    .int("Use whole minutes.")
    .min(0)
    .max(600, "Preparation time cannot be more than 10 hours.")
    .nullish()
    .transform((v) => v ?? null),
  taxRateName: z.string().trim().min(1, "Choose a tax rate.").max(40),
  stationKey: stationKeyField.default("kitchen"),
  imageAssetId: uuid.nullish().transform((v) => v ?? null),
});

export const createItemSchema = itemFieldsSchema.extend({
  variants: z
    .array(variantInputSchema)
    .min(1, "Add at least one price.")
    .max(MAX_VARIANTS, `A dish can have up to ${MAX_VARIANTS} sizes.`),
});
export type CreateItemInput = z.input<typeof createItemSchema>;

export const updateItemSchema = itemFieldsSchema.partial().extend({
  variants: z
    .array(variantInputSchema)
    .min(1, "Add at least one price.")
    .max(MAX_VARIANTS)
    .optional(),
});
export type UpdateItemInput = z.input<typeof updateItemSchema>;

export const modifierInputSchema = z.object({
  id: uuid.optional(),
  name: nameField("the choice", 60),
  priceDeltaPaise: paiseField.default(0),
  available: z.boolean().default(true),
});
export type ModifierInput = z.infer<typeof modifierInputSchema>;

export const groupInputSchema = z
  .object({
    name: nameField("the group", 80),
    minSelect: z.number().int().min(0, "Cannot be below 0.").max(50).default(0),
    maxSelect: z
      .number()
      .int()
      .min(1, "Choose at most 1 or more, or leave it empty for no limit.")
      .max(50)
      .nullish()
      .transform((v) => v ?? null),
    modifiers: z
      .array(modifierInputSchema)
      .min(1, "Add at least one choice.")
      .max(MAX_MODIFIERS_PER_GROUP),
  })
  .superRefine((g, ctx) => {
    if (g.maxSelect !== null && g.maxSelect < g.minSelect) {
      ctx.addIssue({
        code: "custom",
        path: ["maxSelect"],
        message: "The most cannot be less than the least.",
      });
    }
    if (g.minSelect > g.modifiers.length) {
      ctx.addIssue({
        code: "custom",
        path: ["minSelect"],
        message: "You asked customers to choose more than you offer.",
      });
    }
  });
export type GroupInput = z.input<typeof groupInputSchema>;

/** Parses with a schema and turns the first problems into a readable validation error. */
export function parseInput<T extends z.ZodType>(schema: T, raw: unknown): z.output<T> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fields: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join(".") || "_";
    (fields[key] ??= []).push(issue.message);
  }
  throw AppError.validation("Check the highlighted fields and try again.", fields);
}
