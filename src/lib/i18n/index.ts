/**
 * Interface text in more than one language (Tech_9.7.1, PRD_9.7.1). English is the default and the
 * fallback: a key with no translation shows the English text, so the interface is never blank
 * (UX_9.7.1). Sentences are kept whole, never glued from pieces, so they can be translated properly.
 *
 * This is a small catalogue rather than a framework on purpose (braindump A64): the guest ordering
 * screen is the one place that is translated, and its text is a few dozen sentences. Menu content
 * (dish and category names) is translated separately, per restaurant, in the menu module.
 */
export const LOCALES = ["en", "hi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "kaleva-locale";
export const LOCALE_LABELS: Record<Locale, string> = { en: "English", hi: "हिन्दी" };

export function parseLocale(value: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(value ?? "") ? (value as Locale) : DEFAULT_LOCALE;
}

export const EN = {
  "menu.tab.menu": "Menu",
  "menu.tab.orders": "Your orders",
  "menu.tab.label": "Menu or your orders",
  "action.callWaiter": "Call waiter",
  "action.requestBill": "Request bill",
  "action.viewOrder": "View order",
  "status.callingWaiter": "Calling...",
  "status.waiterCalled": "Waiter called",
  "status.billRequested": "Bill requested",
  "status.couldNot": "Could not call",
  "banner.closed": "Ordering is closed right now. You can still look at the menu.",
  "banner.paused":
    "The bill has been requested. Ordering is paused. Ask your server if you want to add something.",
  "banner.canOrder": "You can order from here",
  "banner.people": "{table} · {count} people ordering",
  "cart.title": "Your order",
  "cart.subtotal": "Subtotal",
  "cart.serviceCharge": "Service charge",
  "cart.taxes": "Taxes",
  "cart.roundOff": "Round off",
  "cart.total": "Total",
  "cart.taxesIncluded": "Taxes included.",
  "cart.taxesAdded": "Taxes added at billing.",
  "cart.placeOrder": "Place order",
  "cart.placing": "Placing your order…",
  "cart.stillTrying": "Still trying…",
  "order.status.pending_confirmation": "Waiting for the restaurant",
  "order.status.confirmed": "Confirmed",
  "order.status.in_preparation": "In the kitchen",
  "order.status.ready": "Ready",
  "order.status.served": "Served",
  "order.status.settled": "Served",
  "order.status.rejected": "Declined",
  "order.status.cancelled": "Cancelled",
  "order.status.unknown": "In progress",
  "language.label": "Language",
} as const;
export type MessageKey = keyof typeof EN;

const HI: Partial<Record<MessageKey, string>> = {
  "menu.tab.menu": "मेन्यू",
  "menu.tab.orders": "आपके ऑर्डर",
  "menu.tab.label": "मेन्यू या आपके ऑर्डर",
  "action.callWaiter": "वेटर को बुलाएँ",
  "action.requestBill": "बिल मँगवाएँ",
  "action.viewOrder": "ऑर्डर देखें",
  "status.callingWaiter": "बुला रहे हैं…",
  "status.waiterCalled": "वेटर को बुलाया गया",
  "status.billRequested": "बिल मँगवाया गया",
  "status.couldNot": "बुला नहीं सके",
  "banner.closed": "अभी ऑर्डर बंद हैं। आप मेन्यू देख सकते हैं।",
  "banner.paused":
    "बिल मँगवाया जा चुका है। ऑर्डर रुके हुए हैं। कुछ और चाहिए तो अपने सर्वर से पूछें।",
  "banner.canOrder": "आप यहीं से ऑर्डर कर सकते हैं",
  "banner.people": "{table} · {count} लोग ऑर्डर कर रहे हैं",
  "cart.title": "आपका ऑर्डर",
  "cart.subtotal": "उप-योग",
  "cart.serviceCharge": "सर्विस चार्ज",
  "cart.taxes": "कर",
  "cart.roundOff": "राउंड ऑफ़",
  "cart.total": "कुल",
  "cart.taxesIncluded": "कर शामिल हैं।",
  "cart.taxesAdded": "कर बिलिंग के समय जोड़े जाएँगे।",
  "cart.placeOrder": "ऑर्डर करें",
  "cart.placing": "ऑर्डर भेजा जा रहा है…",
  "cart.stillTrying": "अब भी कोशिश जारी है…",
  "order.status.pending_confirmation": "रेस्टोरेंट की पुष्टि का इंतज़ार",
  "order.status.confirmed": "पुष्टि हो गई",
  "order.status.in_preparation": "रसोई में",
  "order.status.ready": "तैयार",
  "order.status.served": "परोसा गया",
  "order.status.settled": "परोसा गया",
  "order.status.rejected": "अस्वीकृत",
  "order.status.cancelled": "रद्द",
  "order.status.unknown": "जारी है",
  "language.label": "भाषा",
};

const CATALOGUES: Record<Locale, Partial<Record<MessageKey, string>>> = { en: EN, hi: HI };

/** The text for a key in a language, falling back to English. `{name}` placeholders are filled from `vars`. */
export function translate(
  locale: Locale,
  key: MessageKey,
  vars: Record<string, string | number> = {},
): string {
  const template = CATALOGUES[locale][key] ?? EN[key];
  return template.replace(/\{(\w+)\}/g, (_m, name: string) => String(vars[name] ?? `{${name}}`));
}

/** Keys that have a translation in a language. Used by a test that checks the catalogue is complete. */
export function missingKeys(locale: Locale): MessageKey[] {
  return (Object.keys(EN) as MessageKey[]).filter((k) => locale !== "en" && !CATALOGUES[locale][k]);
}
