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
  platformSignIn,
  platformSignOut,
  revokeSupportAccess,
} from "@/modules/platform";
import { suspendTenant, reactivateTenant, setFeatureFlagOverride } from "@/modules/subscriptions";

const text = (fd: FormData, key: string) =>
  typeof fd.get(key) === "string" ? (fd.get(key) as string) : "";

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: serverEnv().APP_URL.startsWith("https://"),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/** Email and password. On success the session cookie is set and the person lands on the platform. */
export const platformPasswordAction = publicFormAction("platform.signInPassword", async (fd) => {
  const { token } = await platformSignIn(
    { email: text(fd, "email"), password: text(fd, "password") },
    requestMeta(await headers()),
  );
  (await cookies()).set(PLATFORM_COOKIE, token, cookieOptions(8 * 60 * 60));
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

export const openAccessAction = platformFormAction(
  "platform.action.openAccess",
  async (admin, fd) => {
    const parsed = grantForm.parse({
      organizationId: text(fd, "organizationId"),
      reason: text(fd, "reason"),
    });
    const grant = await openSupportAccess(admin.id, admin.name, parsed, {
      ip: requestMeta(await headers()).ip,
    });
    redirect(`/platform/org/${grant.organizationId}?grant=${grant.id}`);
  },
);

export const endAccessAction = platformFormAction(
  "platform.action.endAccess",
  async (admin, fd) => {
    await revokeSupportAccess(admin.id, text(fd, "grantId"));
    redirect("/platform");
  },
);

export const suspendTenantAction = platformFormAction(
  "platform.action.suspendTenant",
  async (admin, fd) => {
    const orgId = text(fd, "organizationId");
    const reason = text(fd, "reason");
    const confirmedName = text(fd, "confirmedName");
    await suspendTenant(admin.id, orgId, { reason, confirmedName });
    redirect("/platform");
  },
);

export const reactivateTenantAction = platformFormAction(
  "platform.action.reactivateTenant",
  async (admin, fd) => {
    const orgId = text(fd, "organizationId");
    const reason = text(fd, "reason");
    await reactivateTenant(admin.id, orgId, { reason });
    redirect("/platform");
  },
);

export const setFlagOverrideAction = platformFormAction(
  "platform.action.setFlagOverride",
  async (admin, fd) => {
    const orgId = text(fd, "organizationId");
    const flagKey = text(fd, "flagKey");
    const enabled = text(fd, "enabled") === "true";
    await setFeatureFlagOverride(admin.id, orgId, flagKey, enabled);
    redirect("/platform/flags");
  },
);
