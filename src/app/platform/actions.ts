"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { publicFormAction } from "@/lib/http/action";
import { registerOperation } from "@/lib/http/pipeline";
import { requestMeta } from "@/lib/http/request";
import {
  AI_PROVIDER_LABEL,
  PLATFORM_COOKIE,
  addPlatformAdmin,
  aiProviderSchema,
  changeOwnPlatformPassword,
  extendTrial,
  openSupportAccess,
  platformChangePlan,
  platformFormAction,
  platformSignIn,
  platformSignOut,
  revokePlatformAdminSessions,
  revokeSupportAccess,
  setAiProvider,
  setAnnouncement,
  setPlatformAdminStatus,
} from "@/modules/platform";
import { suspendTenant, reactivateTenant, setFeatureFlagOverride } from "@/modules/subscriptions";
import { hashToken } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { providerKeys } from "@/modules/menu-extract";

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
    redirect("/platform/restaurants");
  },
);

export const suspendTenantAction = platformFormAction(
  "platform.action.suspendTenant",
  async (admin, fd) => {
    const orgId = text(fd, "organizationId");
    const reason = text(fd, "reason");
    const confirmedName = text(fd, "confirmedName");
    await suspendTenant(admin.id, orgId, { reason, confirmedName });
    redirect("/platform/restaurants");
  },
);

export const reactivateTenantAction = platformFormAction(
  "platform.action.reactivateTenant",
  async (admin, fd) => {
    const orgId = text(fd, "organizationId");
    const reason = text(fd, "reason");
    await reactivateTenant(admin.id, orgId, { reason });
    redirect("/platform/restaurants");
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

export const setAiProviderAction = platformFormAction(
  "platform.action.setAiProvider",
  async (admin, fd) => {
    const provider = aiProviderSchema.parse(text(fd, "provider"));
    // Fail closed: switching to a provider with no key would silently turn menu reading off for every restaurant.
    if (!providerKeys()[provider]) {
      throw AppError.validation(
        `${AI_PROVIDER_LABEL[provider]} has no API key in the server environment yet. Add it, then switch.`,
      );
    }
    await setAiProvider(admin.id, provider);
    revalidatePath("/platform/system");
    return { status: "ok", message: `Menu reading now uses ${AI_PROVIDER_LABEL[provider]}.` };
  },
);

export const changePlanAction = platformFormAction(
  "platform.action.changePlan",
  async (admin, fd) => {
    const organizationId = text(fd, "organizationId");
    await platformChangePlan(admin.id, organizationId, {
      planSlug: text(fd, "planSlug"),
      billingCycle: text(fd, "billingCycle"),
      reason: text(fd, "reason"),
    });
    revalidatePath(`/platform/restaurants/${organizationId}`);
    revalidatePath("/platform/restaurants");
    return { status: "ok", message: "Plan changed." };
  },
);

export const extendTrialAction = platformFormAction(
  "platform.action.extendTrial",
  async (admin, fd) => {
    const organizationId = text(fd, "organizationId");
    await extendTrial(admin.id, organizationId, {
      days: text(fd, "days"),
      reason: text(fd, "reason"),
    });
    revalidatePath(`/platform/restaurants/${organizationId}`);
    return { status: "ok", message: "Trial extended." };
  },
);

export const setAnnouncementAction = platformFormAction(
  "platform.action.setAnnouncement",
  async (admin, fd) => {
    const enabled = ["on", "true"].includes(text(fd, "enabled"));
    await setAnnouncement(admin.id, {
      enabled,
      message: text(fd, "message"),
      tone: text(fd, "tone") || "info",
    });
    revalidatePath("/platform/system");
    return {
      status: "ok",
      message: enabled
        ? "The announcement is showing to every restaurant."
        : "The announcement is hidden.",
    };
  },
);

export const addAdminAction = platformFormAction("platform.action.addAdmin", async (admin, fd) => {
  await addPlatformAdmin(admin.id, {
    name: text(fd, "name"),
    email: text(fd, "email"),
    password: text(fd, "password"),
  });
  revalidatePath("/platform/admins");
  return { status: "ok", message: "Super Admin added. Share the password with them privately." };
});

export const setAdminStatusAction = platformFormAction(
  "platform.action.setAdminStatus",
  async (admin, fd) => {
    await setPlatformAdminStatus(admin.id, {
      adminId: text(fd, "adminId"),
      status: text(fd, "status"),
    });
    revalidatePath("/platform/admins");
    return { status: "ok" };
  },
);

export const revokeAdminSessionsAction = platformFormAction(
  "platform.action.revokeAdminSessions",
  async (admin, fd) => {
    await revokePlatformAdminSessions(admin.id, text(fd, "adminId"));
    revalidatePath("/platform/admins");
    return { status: "ok" };
  },
);

export const changePasswordAction = platformFormAction(
  "platform.action.changePassword",
  async (admin, fd) => {
    if (text(fd, "next") !== text(fd, "confirm")) {
      throw AppError.validation("The two new passwords are not the same.", {
        confirm: ["The two new passwords are not the same."],
      });
    }
    const token = (await cookies()).get(PLATFORM_COOKIE)?.value;
    await changeOwnPlatformPassword(
      admin.id,
      { current: text(fd, "current"), next: text(fd, "next") },
      token ? hashToken(token) : undefined,
    );
    return { status: "ok", message: "Password changed. Your other sign-ins were ended." };
  },
);
