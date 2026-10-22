/**
 * A restaurant that does not charge GST has no tax rates to choose from. "No tax" is always available and is a 0% rate
 * that needs no row (Tech_3.1.1). Dishes that point at it are priced with no tax.
 */
export const NO_TAX_RATE = "No tax";

/** The restaurant rates followed by "No tax", for pickers and for checking a dish tax rate. */
export function withNoTax(names: readonly string[]): string[] {
  return [...names.filter((n) => n !== NO_TAX_RATE), NO_TAX_RATE];
}
