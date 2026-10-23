"use client";

import { createContext, useContext, useMemo } from "react";
import { DEFAULT_LOCALE, translate, type Locale, type MessageKey } from "@/lib/i18n";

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
