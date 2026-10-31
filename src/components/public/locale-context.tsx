"use client";

import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, LOCALE_COOKIE, parseLocale, translate, type Locale, type MessageKey } from "@/lib/i18n";

/** The guest's language for the ordering screens. Without a provider everything is in English. */
const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** `const t = useT(); t("cart.total")`. */
export function useT(): (key: MessageKey, vars?: Record<string, string | number>) => string {
  const locale = useLocale();
  return useMemo(() => (key, vars) => translate(locale, key, vars), [locale]);
}

function subscribeToNothing(): () => void {
  return () => {};
}

function localeFromCookie(): Locale {
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${LOCALE_COOKIE}=`));
  return parseLocale(match ? decodeURIComponent(match.slice(LOCALE_COOKIE.length + 1)) : null);
}

/**
 * Text in the guest's language on a page that is cached and so cannot read the language cookie on the server (the public
 * restaurant page, issue #14). The server sends the English text; in the browser it switches to the language the guest chose.
 */
export function Tr({ k, vars }: { k: MessageKey; vars?: Record<string, string | number> }) {
  const locale = useSyncExternalStore(subscribeToNothing, localeFromCookie, () => DEFAULT_LOCALE);
  return <>{translate(locale, k, vars)}</>;
}
