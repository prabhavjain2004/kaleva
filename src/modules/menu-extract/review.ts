import { CSV_COLUMNS, guardCell, toCsv } from "@/modules/menu/client";
import type { DietaryMark, ExtractedDish } from "./shape";

/**
 * The review table's rows, kept as plain text so the owner can type into them. Nothing here is trusted: the rows are
 * written out as a menu file and go through the same check and import as an uploaded spreadsheet.
 */
export type ReviewSize = { name: string; price: string };

export type ReviewDish = {
  id: string;
  category: string;
  name: string;
  description: string;
  /** Empty until a mark is chosen. */
  mark: DietaryMark | "";
  /** True while the mark is the model's guess and the owner has not looked at it. */
  markGuessed: boolean;
  sizes: ReviewSize[];
};

const priceText = (price: number | null) => (price === null ? "" : String(price));

export function toReviewDishes(dishes: readonly ExtractedDish[]): ReviewDish[] {
  return dishes.map((d, i) => ({
    id: `dish-${i}`,
    category: d.category,
    name: d.name,
    description: d.description ?? "",
    mark: d.mark ?? "",
    markGuessed: d.mark !== null && !d.markPrinted,
    sizes: d.sizes.map((s) => ({ name: s.name, price: priceText(s.price) })),
  }));
}

export type ImportDefaults = {
  /** The tax rate name for every dish. Empty lets the importer pick the only rate, or ask. */
  taxRate: string;
  /** The kitchen counter key for every dish. Empty lets the importer use the default counter. */
  counter: string;
};

/**
 * Writes the rows as a menu file (one row per size). `rowToDish[n]` is the index of the dish that spreadsheet row `n`
 * belongs to, so a problem the check reports for a row can be shown against the right dish.
 */
export function reviewToCsv(
  dishes: readonly ReviewDish[],
  defaults: ImportDefaults,
): { csv: string; rowToDish: number[] } {
  const rows: string[][] = [[...CSV_COLUMNS]];
  const rowToDish: number[] = [-1, -1];
  dishes.forEach((dish, index) => {
    const sizes = dish.sizes.length > 0 ? dish.sizes : [{ name: "", price: "" }];
    sizes.forEach((size, i) => {
      const first = i === 0;
      rows.push([
        guardCell(dish.category.trim()),
        "",
        guardCell(dish.name.trim()),
        first ? guardCell(dish.description.trim()) : "",
        first ? dish.mark : "",
        guardCell(size.name.trim()),
        size.price.trim(),
        first ? defaults.taxRate : "",
        first ? defaults.counter : "",
        "",
        "",
      ]);
      rowToDish.push(index);
    });
  });
  return { csv: toCsv(rows), rowToDish };
}
