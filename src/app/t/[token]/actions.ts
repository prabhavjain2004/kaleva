"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { publicFormAction } from "@/lib/http/action";
import { clientIp } from "@/lib/http/request";
import { startCustomerGoogleSignIn } from "@/modules/identity";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n";

/** Remembers the guest's language for a year. Only the two known languages are accepted. */
export const setLocaleAction = publicFormAction("guest.setLocale", async (fd) => {
  const value = fd.get("locale");
  const locale = parseLocale(typeof value === "string" ? value : null);
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  });
  return { status: "ok" };
});

/**
 * "Continue with Google" at a table, asked when the customer places their first order. It sends them to Google and then back to
 * the same table menu, where the cart is still waiting. Only a table menu address is accepted as the place to return to.
 */
export const customerGoogleAction = publicFormAction("customer.google", async (fd) => {
  const token = fd.get("token");
  const test = fd.get("test") === "1";
  const h = await headers();
  const { url } = await startCustomerGoogleSignIn(
    `/t/${typeof token === "string" ? token : ""}${test ? "?test=1" : ""}`,
    { headers: h, ip: clientIp(h) },
  );
  redirect(url);
});
