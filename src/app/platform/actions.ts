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
  openSupportAccess,
  platformFormAction,
  platformSignIn,
  platformSignOut,
  revokePlatformAdminSessions,
  revokeSupportAccess,
  setAiProvider,
  setAnnouncement,
  setPlatformAdminStatus,
} from "@/modules/platform";
import {
  extendOrganizationTrial,
  grantEntitlementDays,
  reactivateTenant,
  recordOfflinePayment,
  refundSubscriptionPayment,
  saveBillingConfig,
  savePrice,
  savePromo,
  saveProduct,
  setFeatureFlagOverride,
  suspendTenant,
} from "@/modules/subscriptions";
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

export const extendTrialAction = platformFormAction(
  "platform.action.extendTrial",
  async (admin, fd) => {
    const organizationId = text(fd, "organizationId");
    await extendOrganizationTrial(admin.id, organizationId, {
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

/* ---------- Plans, prices, promo codes and billing settings ---------- */

const checked = (fd: FormData, key: string) => ["on", "true"].includes(text(fd, key));

/** Rupees as typed ("499" or "499.50") to paise. Anything else is refused by the service. */
function rupeesToPaise(raw: string): number {
  const cleaned = raw.replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw AppError.validation("Enter a price in rupees, for example 499 or 499.50.", {
      price: ["Enter a price in rupees, for example 499 or 499.50."],
    });
  }
  return Math.round(Number(cleaned) * 100);
}

export const saveProductAction = platformFormAction("platform.action.saveProduct", async (admin, fd) => {
  const id = text(fd, "id");
  await saveProduct(admin.id, {
    ...(id ? { id } : { slug: text(fd, "slug"), kind: text(fd, "kind") || "addon" }),
    name: text(fd, "name"),
    description: text(fd, "description"),
    active: checked(fd, "active"),
    sellable: checked(fd, "sellable"),
    sortOrder: text(fd, "sortOrder") || "0",
    reason: text(fd, "reason"),
  });
  revalidatePath("/platform/plans");
  return { status: "ok", message: "Product saved." };
});

export const savePriceAction = platformFormAction("platform.action.savePrice", async (admin, fd) => {
  await savePrice(admin.id, {
    productId: text(fd, "productId"),
    durationDays: text(fd, "durationDays"),
    pricePaise: rupeesToPaise(text(fd, "price")),
    active: checked(fd, "active"),
    reason: text(fd, "reason"),
  });
  revalidatePath("/platform/plans");
  return { status: "ok", message: "Price saved." };
});

export const savePromoAction = platformFormAction("platform.action.savePromo", async (admin, fd) => {
  const id = text(fd, "id");
  const type = text(fd, "discountType");
  await savePromo(admin.id, {
    ...(id ? { id } : {}),
    code: text(fd, "code"),
    description: text(fd, "description"),
    discountType: type,
    percent: type === "percent" ? text(fd, "percent") : null,
    amountPaise: type === "amount" ? rupeesToPaise(text(fd, "amount")) : null,
    productSlugs: fd.getAll("productSlugs").filter((v): v is string => typeof v === "string"),
    firstPaymentOnly: checked(fd, "firstPaymentOnly"),
    validFrom: text(fd, "validFrom") || null,
    validUntil: text(fd, "validUntil") || null,
    maxRedemptions: text(fd, "maxRedemptions") || null,
    perOrgLimit: text(fd, "perOrgLimit") || "1",
    active: checked(fd, "active"),
    reason: text(fd, "reason"),
  });
  revalidatePath("/platform/promos");
  return { status: "ok", message: "Promo code saved." };
});

export const saveBillingConfigAction = platformFormAction("platform.action.saveBillingConfig", async (admin, fd) => {
  const list = (key: string) => text(fd, key).split(",").map((v) => v.trim()).filter(Boolean);
  await saveBillingConfig(
    admin.id,
    {
      trialDays: text(fd, "trialDays"),
      trialAddons: list("trialAddons"),
      graceHours: text(fd, "graceHours"),
      reminderDays: list("reminderDays"),
      finalWarningHours: text(fd, "finalWarningHours"),
      gstRateBp: Math.round(Number(text(fd, "gstPercent") || "0") * 100),
      addonAlignWithCore: checked(fd, "addonAlignWithCore"),
    },
    text(fd, "reason"),
  );
  revalidatePath("/platform/plans");
  return { status: "ok", message: "Billing settings saved." };
});

export const recordOfflinePaymentAction = platformFormAction(
  "platform.action.recordOfflinePayment",
  async (admin, fd) => {
    const organizationId = text(fd, "organizationId");
    const result = await recordOfflinePayment(admin.id, organizationId, {
      lines: fd
        .getAll("line")
        .filter((v): v is string => typeof v === "string")
        .map((v) => {
          const [branchId, productSlug] = v.split("|");
          return { branchId, productSlug, days: text(fd, "days") };
        }),
      amountPaise: rupeesToPaise(text(fd, "amount")),
      reference: text(fd, "reference"),
      reason: text(fd, "reason"),
    });
    revalidatePath(`/platform/restaurants/${organizationId}`);
    return { status: "ok", message: result.duplicate ? "That reference was already recorded." : "Payment recorded." };
  },
);

export const grantDaysAction = platformFormAction("platform.action.grantDays", async (admin, fd) => {
  const organizationId = text(fd, "organizationId");
  await grantEntitlementDays(admin.id, organizationId, {
    ...(text(fd, "branchId") ? { branchId: text(fd, "branchId") } : {}),
    productSlug: text(fd, "productSlug"),
    days: text(fd, "days"),
    reason: text(fd, "reason"),
  });
  revalidatePath(`/platform/restaurants/${organizationId}`);
  return { status: "ok", message: "Free days added." };
});

export const refundPaymentAction = platformFormAction("platform.action.refundPayment", async (admin, fd) => {
  const organizationId = text(fd, "organizationId");
  await refundSubscriptionPayment(admin.id, organizationId, text(fd, "paymentId"), {
    amountPaise: rupeesToPaise(text(fd, "amount")),
    revokeAccess: checked(fd, "revokeAccess"),
    reason: text(fd, "reason"),
  });
  revalidatePath(`/platform/restaurants/${organizationId}`);
  return { status: "ok", message: "Refund recorded." };
});
