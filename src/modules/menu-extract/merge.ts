import {
  MAX_DISHES_TOTAL,
  MAX_SIZES_PER_DISH,
  type ExtractedDish,
  type ExtractedPage,
} from "./shape";

const key = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Joins what was read from each page into one list. The same dish seen twice (a page photographed twice, or a
 * dish repeated under the same heading) becomes one: sizes are combined, a printed veg mark wins over a guess and
 * the first description is kept. Order follows the pages.
 */
export function mergePages(pages: readonly ExtractedPage[]): {
  dishes: ExtractedDish[];
  truncated: boolean;
} {
  const byKey = new Map<string, ExtractedDish>();
  let truncated = false;
  for (const page of pages) {
    for (const dish of page.dishes) {
      const id = `${key(dish.category)}\u0000${key(dish.name)}`;
      const existing = byKey.get(id);
      if (!existing) {
        if (byKey.size >= MAX_DISHES_TOTAL) {
          truncated = true;
          continue;
        }
        byKey.set(id, { ...dish, sizes: dish.sizes.map((s) => ({ ...s })) });
        continue;
      }
      if (!existing.description && dish.description) existing.description = dish.description;
      if (dish.mark && (existing.mark === null || (dish.markPrinted && !existing.markPrinted))) {
        existing.mark = dish.mark;
        existing.markPrinted = dish.markPrinted;
      }
      for (const size of dish.sizes) {
        const same = existing.sizes.find((s) => key(s.name) === key(size.name));
        if (same) {
          if (same.price === null) same.price = size.price;
        } else if (existing.sizes.length < MAX_SIZES_PER_DISH) {
          existing.sizes.push({ ...size });
        }
      }
    }
  }
  return { dishes: [...byKey.values()], truncated };
}
