import { z } from "zod";
import { MAX_PRICE_PAISE } from "@/modules/menu/client";

/**
 * What the reading model hands back, and the checked shape the rest of the product works with. The model's reply is
 * untrusted text: it is parsed leniently (one bad dish does not lose the page) and everything that survives is
 * cleaned and bounded here, so nothing downstream sees a raw model value.
 */
export type DietaryMark = "veg" | "non_veg" | "egg";

/** A price in rupees as printed on the menu, or null when the model could not read one. */
export type ExtractedSize = { name: string; price: number | null };

export type ExtractedDish = {
  category: string;
  name: string;
  description: string | null;
  /** The mark the model chose. Null when it could not tell at all. */
  mark: DietaryMark | null;
  /** True when the menu itself shows the mark (a dot or a label). False means the model guessed from the name. */
  markPrinted: boolean;
  sizes: ExtractedSize[];
};

export type ExtractedPage = {
  dishes: ExtractedDish[];
  /** Entries the model returned that were too broken to keep. Shown so the owner knows to look. */
  skipped: number;
  /** A short remark from the model, for example that the page looked blurry. */
  notes: string | null;
};

export const MAX_DISHES_PER_PAGE = 200;
export const MAX_DISHES_TOTAL = 600;
export const MAX_SIZES_PER_DISH = 8;

export class ReplyError extends Error {}

const CONTROL = /[\u0000-\u001f\u007f]+/g;

const clean = (value: unknown, max: number): string =>
  typeof value === "string"
    ? value.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max)
    : "";

/** Category names go into a cell the importer splits on these characters, so they are replaced here. */
const categoryName = (value: unknown): string =>
  clean(value, 80)
    .replace(/[;|:[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// A price as printed: an optional ₹ or Rs, digits (with Indian or Western commas), up to two decimals, an optional "/-".
// Ranges such as "180-220", negatives and anything with extra words are not prices.
const PRICE_TEXT = /^(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})*|\d+)(\.\d{1,2})?\s*(?:\/-|\/=|-)?$/i;

/** Turns "₹180", "180/-", "1,200.50" or 180 into rupees with at most two decimals. Anything else is null. */
export function toRupees(value: unknown): number | null {
  let rupees: number;
  if (typeof value === "number") rupees = value;
  else if (typeof value === "string") {
    const m = PRICE_TEXT.exec(value.trim());
    if (!m) return null;
    rupees = Number((m[1] as string).replace(/,/g, "") + (m[2] ?? ""));
  } else return null;
  rupees = Math.round(rupees * 100) / 100;
  if (!Number.isFinite(rupees) || rupees <= 0 || rupees * 100 > MAX_PRICE_PAISE) return null;
  return rupees;
}

export function toMark(value: unknown): DietaryMark | null {
  if (typeof value !== "string") return null;
  const v = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z]+/g, "_");
  if (["veg", "vegetarian", "v", "pure_veg"].includes(v)) return "veg";
  if (["non_veg", "nonveg", "non_vegetarian", "nv", "meat"].includes(v)) return "non_veg";
  if (["egg", "eggetarian", "e", "contains_egg"].includes(v)) return "egg";
  return null;
}

const sizeSchema = z.object({
  name: z.unknown().optional(),
  price: z.unknown().optional(),
});

const dishSchema = z.object({
  name: z.unknown(),
  description: z.unknown().optional(),
  dietary_mark: z.unknown().optional(),
  mark_printed: z.unknown().optional(),
  price: z.unknown().optional(),
  sizes: z.array(z.unknown()).optional(),
});

const categorySchema = z.object({
  name: z.unknown().optional(),
  dishes: z.array(z.unknown()).optional(),
});

const replySchema = z.object({
  categories: z.array(z.unknown()),
  notes: z.unknown().optional(),
});

/** Finds the JSON object in a reply that may be wrapped in a code fence or in a sentence. */
function jsonText(text: string): string {
  const unfenced = text.replace(/```(?:json)?/gi, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) throw new ReplyError("The reply had no JSON in it.");
  return unfenced.slice(start, end + 1);
}

function readSizes(dish: z.infer<typeof dishSchema>): ExtractedSize[] {
  const sizes: ExtractedSize[] = [];
  for (const raw of dish.sizes ?? []) {
    const parsed = sizeSchema.safeParse(raw);
    if (!parsed.success) continue;
    sizes.push({ name: clean(parsed.data.name, 60), price: toRupees(parsed.data.price) });
    if (sizes.length >= MAX_SIZES_PER_DISH) break;
  }
  if (sizes.length === 0) sizes.push({ name: "", price: toRupees(dish.price) });
  // Sizes need distinct names. One unnamed size stays unnamed (the importer calls it Regular).
  const seen = new Set<string>();
  return sizes.map((s, i) => {
    let name = s.name;
    if (name === "" && sizes.length > 1) name = `Option ${i + 1}`;
    while (name !== "" && seen.has(name.toLowerCase())) name = `${name} ${i + 1}`;
    seen.add(name.toLowerCase());
    return { name, price: s.price };
  });
}

/** Reads the model's text into a checked page. Throws {@link ReplyError} when there is nothing usable. */
export function parseModelReply(text: string): ExtractedPage {
  let json: unknown;
  try {
    json = JSON.parse(jsonText(text));
  } catch (error) {
    throw error instanceof ReplyError ? error : new ReplyError("The reply was not valid JSON.");
  }
  const reply = replySchema.safeParse(json);
  if (!reply.success) throw new ReplyError("The reply did not have a list of categories.");

  const dishes: ExtractedDish[] = [];
  let skipped = 0;
  for (const rawCategory of reply.data.categories) {
    const category = categorySchema.safeParse(rawCategory);
    if (!category.success) {
      skipped += 1;
      continue;
    }
    const heading = categoryName(category.data.name) || "Menu";
    for (const rawDish of category.data.dishes ?? []) {
      const dish = dishSchema.safeParse(rawDish);
      const name = dish.success ? clean(dish.data.name, 120) : "";
      if (!dish.success || name === "" || dishes.length >= MAX_DISHES_PER_PAGE) {
        skipped += 1;
        continue;
      }
      const mark = toMark(dish.data.dietary_mark);
      dishes.push({
        category: heading,
        name,
        description: clean(dish.data.description, 500) || null,
        mark,
        markPrinted: mark !== null && dish.data.mark_printed === true,
        sizes: readSizes(dish.data),
      });
    }
  }
  const notes = clean(reply.data.notes, 300) || null;
  return { dishes, skipped, notes };
}
