/**
 * The right form of a word for a count, with no library (issue #77). English only: staff screens and server messages. The guest
 * screens use the translation catalogue in `src/lib/i18n`, which keeps whole sentences.
 */

/** `pluralWord(1, "order")` is "order", `pluralWord(2, "order")` is "orders". Pass the plural for words that need it. */
export function pluralWord(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

/** `plural(1, "order")` is "1 order", `plural(2, "order")` is "2 orders", `plural(0, "order")` is "0 orders". */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${pluralWord(count, singular, pluralForm)}`;
}
