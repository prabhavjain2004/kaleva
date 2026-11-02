import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { InvalidCode } from "@/components/public/invalid-code";
import { TableApp } from "@/components/public/table-app";
import { LanguageSwitcher } from "@/components/public/language-switcher";
import { LocaleProvider } from "@/components/public/locale-context";
import { notoDevanagari } from "@/lib/fonts";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n";
import { clientIp } from "@/lib/http/request";
import { themeFor } from "@/lib/public-theme";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { getRecognisedGuest } from "@/modules/crm";
import { customerSignInEnabled, getCustomerFromHeaders } from "@/modules/identity";
import { loadTableMenu } from "@/modules/publicsite";
import { resolveQrToken } from "@/modules/tables";
import { customerGoogleAction, forgetMeAction, setLocaleAction } from "./actions";

/** Table entries are private links: never indexed and never sent on in a referrer (Tech_4.1.5). */
export const metadata: Metadata = {
  title: "Order from your table",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

/**
 * The table menu (PRD_4.4, UX_4.4). The token in the address is checked on every visit. Every kind of bad code (unknown, revoked,
 * a disabled table, too many attempts) shows the same neutral page, so nobody can find out which codes exist (HLD_4.4.2).
 */
export default async function TablePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ test?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  try {
    await enforceRateLimit(RULES.scan, clientIp(await headers()) ?? "unknown");
  } catch {
    return <InvalidCode />;
  }
  const scanned = await resolveQrToken(token);
  const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const menu = scanned ? await loadTableMenu(scanned, new Date(), locale) : null;
  if (!scanned || !menu) return <InvalidCode />;
  // The customer realm's own cookie. Browsing never needs it; only the first order does.
  const customer = await getCustomerFromHeaders(await headers());
  // A returning guest staff have linked to their record here (issue #76). A stranger at this restaurant gets nothing extra.
  const recognised = customer ? await getRecognisedGuest(scanned, customer.id) : null;
  return (
    <div
      style={themeFor(menu.brand.page)}
      className={`bg-bg ${notoDevanagari.variable}`}
      lang={locale}
    >
      <LocaleProvider locale={locale}>
        <TableApp
          languageSwitcher={<LanguageSwitcher locale={locale} action={setLocaleAction} onAccent />}
          token={token}
          testMode={sp.test === "1"}
          table={menu.table}
          counter={menu.counter}
          brand={{ name: menu.brand.name, handle: menu.brand.handle }}
          outlet={{ name: menu.outlet.name, timezone: menu.outlet.timezone }}
          menu={menu.menu}
          ordering={menu.ordering}
          signIn={{
            enabled: customerSignInEnabled(),
            customerName: customer?.name ?? null,
            action: customerGoogleAction,
            welcome: recognised ? { name: recognised.name ?? customer?.name ?? "", points: recognised.points } : null,
            forgetAction: forgetMeAction,
          }}
        />
      </LocaleProvider>
    </div>
  );
}
