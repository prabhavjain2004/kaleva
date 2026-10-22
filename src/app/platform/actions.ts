"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { publicFormAction } from "@/lib/http/action";
import { registerOperation } from "@/lib/http/pipeline";
import { requestMeta } from "@/lib/http/request";
import {
  PLATFORM_COOKIE,
  openSupportAccess,
  platformFormAction,
  platformSignInStep1,
  platformSignInStep2,
  platformSignOut,
  revokeSupportAccess,
} from "@/modules/platform";

const text = (fd: FormData, key: string) => (typeof fd.get(key) === "string" ? (fd.get(key) as string) : "");

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: serverEnv().APP_URL.startsWith("https://"),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/** Step one: the password. On success a short-lived cookie lets the person enter the one-time code. */
export const platformPasswordAction = publicFormAction("platform.signInPassword", async (fd) => {
  const { pendingToken } = await platformSignInStep1(
    { email: text(fd, "email"), password: text(fd, "password") },
    requestMeta(await headers()),
  );
  (await cookies()).set(PLATFORM_COOKIE, pendingToken, cookieOptions(10 * 60));
  return { status: "ok", message: "Enter the code from your authenticator app." };
});

/** Step two: the one-time code. Replaces the pending cookie with the session cookie. */
export const platformCodeAction = publicFormAction("platform.signInCode", async (fd) => {
  const jar = await cookies();
  const pending = jar.get(PLATFORM_COOKIE)?.value ?? "";
  const { token } = await platformSignInStep2(pending, text(fd, "code").replace(/\s/g, ""), requestMeta(await headers()));
  jar.set(PLATFORM_COOKIE, token, cookieOptions(8 * 60 * 60));
  redirect("/platform");
});

registerOperation({ name: "platform.signOutNow", kind: "action", tenantScoped: false });
export async function platformSignOutNow(): Promise<void> {
  const jar = await cookies();
  await platformSignOut(jar.get(PLATFORM_COOKIE)?.value);
  jar.delete(PLATFORM_COOKIE);
  redirect("/platform/login");
}

const grantForm = z.object({ organizationId: z.uuid(), reason: z.string() });

export const openAccessAction = platformFormAction("platform.action.openAccess", async (admin, fd) => {
  const parsed = grantForm.parse({ organizationId: text(fd, "organizationId"), reason: text(fd, "reason") });
  const grant = await openSupportAccess(admin.id, admin.name, parsed, { ip: requestMeta(await headers()).ip });
  redirect(`/platform/org/${grant.organizationId}?grant=${grant.id}`);
});

export const endAccessAction = platformFormAction("platform.action.endAccess", async (admin, fd) => {
  await revokeSupportAccess(admin.id, text(fd, "grantId"));
  redirect("/platform");
});
