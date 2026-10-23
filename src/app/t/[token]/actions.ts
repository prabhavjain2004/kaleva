"use server";

import { cookies } from "next/headers";
import { publicFormAction } from "@/lib/http/action";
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
