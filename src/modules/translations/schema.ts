
/**
 * Menu translations (Tech_9.7.2). Names and descriptions for a language other than the default.
 * A guest sees the translation when there is one and the default text otherwise, so a page is
 * never blank (UX_9.7.1). The default language (English) lives on the dish and category themselves.
 */
export const LOCALES = ["en", "hi"] as const;
export type Locale = (typeof LOCALES)[number];

