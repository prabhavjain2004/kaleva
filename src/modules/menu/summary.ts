/**
 * Plain-words helpers shared by the server and the builder (UX_3.2.1). No imports from the database
 * or the server, so client components can use this file through `@/modules/menu/client`.
 */
export type SelectionRule = { minSelect: number; maxSelect: number | null };

/** "Required. Choose 1." or "Optional. Choose up to 3." */
export function describeSelection({ minSelect, maxSelect }: SelectionRule): string {
  const required = minSelect >= 1;
  const lead = required ? "Required." : "Optional.";
  if (maxSelect === null) {
    return required ? `${lead} Choose at least ${minSelect}.` : `${lead} Choose any number.`;
  }
  if (required && minSelect === maxSelect) return `${lead} Choose ${maxSelect}.`;
  if (required) return `${lead} Choose ${minSelect} to ${maxSelect}.`;
  return `${lead} Choose up to ${maxSelect}.`;
}

export function priceRange(prices: readonly number[]): { min: number; max: number } | null {
  if (prices.length === 0) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}
