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
  "order.runningLate": "Taking a little longer than usual",
  "order.status.in_preparation": "In the kitchen",
  "order.status.ready": "Ready",
  "order.status.served": "Served",
  "order.status.settled": "Served",
  "order.status.rejected": "Declined",
  "order.status.cancelled": "Cancelled",
  "order.status.unknown": "In progress",
  "language.label": "Language",
  "thanks.dining": "Thank you for dining at {name}",
  "thanks.ordering": "Thank you for ordering from {name}",
  "thanks.settled": "Your table has been settled. We hope to see you again.",
  "thanks.collected": "Your order has been collected. We hope to see you again.",
  "thanks.orderAgain": "Order again",
  "thanks.viewReceipt": "View receipt",
  "thanks.restaurantPage": "See the restaurant page",
  "receipt.title": "Digital Receipt",
  "receipt.print": "Print / Save PDF",
  "receipt.paid": "Paid",
  "receipt.gstin": "GSTIN: {gstin}",
  "receipt.invoiceNo": "Invoice No:",
  "receipt.billNo": "Bill #{number}",
  "receipt.date": "Date:",
  "receipt.table": "Table:",
  "receipt.item": "Item",
  "receipt.qtyRate": "Qty x Rate",
  "receipt.amount": "Amount",
  "receipt.discount": "Discount",
  "receipt.comped": "COMPED",
  "receipt.voided": "VOIDED",
  "receipt.subtotal": "Subtotal:",
  "receipt.discounts": "Discounts:",
  "receipt.serviceCharge": "Service Charge:",
  "receipt.roundOff": "Round Off:",
  "receipt.total": "Total:",
  "receipt.paidLabel": "Paid:",
  "receipt.balanceDue": "Balance Due:",
  "receipt.paymentDetails": "Payment Details",
  "receipt.tendered": "Tendered: {amount}",
  "receipt.change": "Change: {amount}",
  "receipt.ref": "Ref: {ref}",
  "receipt.thanks": "Thank you for dining with us!",
  "receipt.expires": "Valid digital copy. Link expires {date}.",
  "feedback.question": "How was your visit?",
  "feedback.scale": "1 is poor, 5 is excellent.",
  "feedback.comment": "Anything you want to add (optional)",
  "feedback.sending": "Sending",
  "feedback.send": "Send",
  "page.openNow": "Open now",
  "page.closed": "Closed",
  "page.chooseOutlet": "Choose an outlet",
  "page.viewMenu": "View menu",
  "page.visit": "Visit",
  "page.poweredBy": "Powered by Kaleva",
  "page.scanToOrder": "Scan table QR to order",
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
  "order.runningLate": "सामान्य से थोड़ा ज़्यादा समय लग रहा है",
  "order.status.in_preparation": "रसोई में",
  "order.status.ready": "तैयार",
  "order.status.served": "परोसा गया",
  "order.status.settled": "परोसा गया",
  "order.status.rejected": "अस्वीकृत",
  "order.status.cancelled": "रद्द",
  "order.status.unknown": "जारी है",
  "language.label": "भाषा",
  "thanks.dining": "{name} में भोजन करने के लिए धन्यवाद",
  "thanks.ordering": "{name} से ऑर्डर करने के लिए धन्यवाद",
  "thanks.settled": "आपकी टेबल का हिसाब हो गया है। हम आपको फिर देखने की आशा करते हैं।",
  "thanks.collected": "आपका ऑर्डर ले लिया गया है। हम आपको फिर देखने की आशा करते हैं।",
  "thanks.orderAgain": "फिर से ऑर्डर करें",
  "thanks.viewReceipt": "रसीद देखें",
  "thanks.restaurantPage": "रेस्टोरेंट का पेज देखें",
  "receipt.title": "डिजिटल रसीद",
  "receipt.print": "प्रिंट करें / PDF सहेजें",
  "receipt.paid": "चुकाया गया",
  "receipt.gstin": "GSTIN: {gstin}",
  "receipt.invoiceNo": "इनवॉइस नं.:",
  "receipt.billNo": "बिल #{number}",
  "receipt.date": "तारीख़:",
  "receipt.table": "टेबल:",
  "receipt.item": "आइटम",
  "receipt.qtyRate": "मात्रा x दर",
  "receipt.amount": "राशि",
  "receipt.discount": "छूट",
  "receipt.comped": "मुफ़्त",
  "receipt.voided": "रद्द",
  "receipt.subtotal": "उप-योग:",
  "receipt.discounts": "छूट:",
  "receipt.serviceCharge": "सर्विस चार्ज:",
  "receipt.roundOff": "राउंड ऑफ़:",
  "receipt.total": "कुल:",
  "receipt.paidLabel": "चुकाया:",
  "receipt.balanceDue": "बकाया:",
  "receipt.paymentDetails": "भुगतान का विवरण",
  "receipt.tendered": "दिया गया: {amount}",
  "receipt.change": "वापसी: {amount}",
  "receipt.ref": "संदर्भ: {ref}",
  "receipt.thanks": "हमारे साथ भोजन करने के लिए धन्यवाद!",
  "receipt.expires": "मान्य डिजिटल प्रति। लिंक {date} को समाप्त होगा।",
  "feedback.question": "आपकी विज़िट कैसी रही?",
  "feedback.scale": "1 खराब है, 5 बहुत बढ़िया।",
  "feedback.comment": "कुछ और जोड़ना चाहें तो लिखें (वैकल्पिक)",
  "feedback.sending": "भेजा जा रहा है",
  "feedback.send": "भेजें",
  "page.openNow": "अभी खुला है",
  "page.closed": "बंद है",
  "page.chooseOutlet": "आउटलेट चुनें",
  "page.viewMenu": "मेन्यू देखें",
  "page.visit": "आइए",
  "page.poweredBy": "Kaleva द्वारा संचालित",
  "page.scanToOrder": "ऑर्डर के लिए टेबल का QR स्कैन करें",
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
