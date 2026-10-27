"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { revalidateTags } from "@/lib/cache";
import { handleTag, publicPageTag } from "@/lib/public-data";
import { formBool, formJson, formNumber, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  addOutlet,
  listOutlets,
  removeSpecialHours,
  saveHours,
  saveOrderingSettings,
  saveOutletDetails,
  saveSpecialHours,
  saveTaxMode,
  setOpenNow,
} from "@/modules/outlets";
import { saveProfile, wantsCounter } from "@/modules/onboarding";
import { createCounterQr } from "@/modules/tables";
import { savePublicPageSettings, setHandle, setOutletHandle } from "@/modules/publicpage";
import { createStation, deleteStation, renameStation } from "@/modules/stations";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import {
  changeSubscriptionPlan,
  requestTenantDeletion,
  cancelTenantDeletion,
  exportTenantData,
} from "@/modules/subscriptions";

const OUTLET_COOKIE = "kaleva-outlet";

/* ---------- Restaurant ---------- */

export const saveRestaurantAction = staffFormAction("settings.saveRestaurant", async (ctx, fd) => {
  const patch: Record<string, string> = { name: formText(fd, "name") };
  for (const key of ["venueType", "outletBand", "menuSameness", "prepStyle", "serviceStyle", "teamSize"]) {
    const v = formText(fd, key);
    if (v) patch[key] = v;
  }
  await saveProfile(ctx, patch);
  // Choosing the counter gives every outlet its Counter QR code at once, so there is nothing more to set up (counter-service.md D1).
  if (wantsCounter(patch["serviceStyle"])) {
    for (const outlet of await listOutlets(ctx)) await createCounterQr(ctx, outlet.id);
  }
  revalidatePath("/app", "layout");
  return { status: "ok", message: "Saved." };
});

export const saveHandleAction = staffFormAction(
  "settings.saveHandle",
  async (ctx, fd) => {
    const { handle } = await setHandle(ctx, formText(fd, "handle"));
    revalidatePath("/app", "layout");
    // The old address now redirects and the new one starts serving: clear both cached pages.
    revalidateTags([publicPageTag(ctx.orgId), handleTag(handle)]);
    return { status: "ok", message: `Your page address is now /${handle}. The old address keeps working and sends people here.` };
  },
  { sensitive: true },
);

export const saveOutletHandleAction = staffFormAction("settings.saveOutletHandle", async (ctx, fd) => {
  const { handle } = await setOutletHandle(ctx, formText(fd, "branchId"), formText(fd, "handle"));
  revalidatePath("/app/settings/outlets");
  return { status: "ok", message: `Outlet address saved as ${handle}.` };
});

/* ---------- Outlets ---------- */

export const saveOutletDetailsAction = staffFormAction("settings.saveOutletDetails", async (ctx, fd) => {
  await saveOutletDetails(ctx, formText(fd, "branchId"), {
    name: formText(fd, "name"),
    timezone: formText(fd, "timezone"),
    businessDayCutoff: formText(fd, "businessDayCutoff"),
    addressLine1: formText(fd, "addressLine1") || null,
    addressLine2: formText(fd, "addressLine2") || null,
    city: formText(fd, "city") || null,
    state: formText(fd, "state") || null,
    postalCode: formText(fd, "postalCode") || null,
  });
  revalidatePath("/app", "layout");
  return { status: "ok", message: "Outlet details saved." };
});

const hoursPayload = z.object({
  branchId: z.uuid(),
  intervals: z.array(z.object({ weekday: z.number().int(), opensAt: z.string(), closesAt: z.string() })).max(60),
});

export const saveHoursAction = staffFormAction("settings.saveHours", async (ctx, fd) => {
  const p = formJson(fd, "payload", hoursPayload);
  await saveHours(ctx, p.branchId, p.intervals);
  revalidatePath("/app/settings/outlets");
  return { status: "ok", message: "Opening hours saved." };
});

/** The public page and the table menu both show open or closed, so a change here clears the cached public page too. */
function refreshOpenState(orgId: string): void {
  revalidatePath("/app/settings/outlets");
  revalidatePath("/app/dashboard");
  revalidateTags([publicPageTag(orgId)]);
}

export const saveSpecialHoursAction = staffFormAction("settings.saveSpecialHours", async (ctx, fd) => {
  const closed = formBool(fd, "closed");
  await saveSpecialHours(ctx, formText(fd, "branchId"), {
    date: formText(fd, "date"),
    closed,
    opensAt: closed ? null : formText(fd, "opensAt") || null,
    closesAt: closed ? null : formText(fd, "closesAt") || null,
    note: formText(fd, "note") || null,
  });
  refreshOpenState(ctx.orgId);
  return { status: "ok", message: "Special hours saved. They replace your usual hours on that date." };
});

export const removeSpecialHoursAction = staffFormAction("settings.removeSpecialHours", async (ctx, fd) => {
  await removeSpecialHours(ctx, formText(fd, "branchId"), formText(fd, "date"));
  refreshOpenState(ctx.orgId);
  return { status: "ok", message: "Special hours removed. Your usual hours apply on that date." };
});

export const setOpenNowAction = staffFormAction("settings.setOpenNow", async (ctx, fd) => {
  const on = formText(fd, "on") === "on";
  await setOpenNow(ctx, formText(fd, "branchId"), on);
  refreshOpenState(ctx.orgId);
  return {
    status: "ok",
    message: on ? "Open now is on. Guests can order until you switch it off." : "Open now is off. Your opening hours apply again.",
  };
});

export const addOutletAction = staffFormAction(
  "settings.addOutlet",
  async (ctx, fd) => {
    const copy = formText(fd, "copyFromBranchId");
    const { branchId } = await addOutlet(ctx, { name: formText(fd, "name"), ...(copy ? { copyFromBranchId: copy } : {}) });
    const jar = await cookies();
    jar.set(OUTLET_COOKIE, branchId, { httpOnly: true, sameSite: "lax", path: "/app", maxAge: 60 * 60 * 24 * 90 });
    revalidatePath("/app", "layout");
    return { status: "ok", message: "Outlet added. You are now looking at it." };
  },
  { sensitive: true },
);

/* ---------- Ordering and billing ---------- */

export const saveOrderingAction = staffFormAction(
  "settings.saveOrdering",
  async (ctx, fd) => {
    const result = await saveOrderingSettings(ctx, formText(fd, "branchId"), {
      orderConfirmationRequired: formBool(fd, "orderConfirmationRequired"),
      confirmationTimeoutMinutes: formNumber(fd, "confirmationTimeoutMinutes", "the alert time"),
      orderingEnabled: formBool(fd, "orderingEnabled"),
      staleSessionAlertHours: formNumber(fd, "staleSessionAlertHours", "the long-open table alert"),
    });
    revalidatePath("/app/settings/ordering");
    if (!result.changed) return { status: "ok", message: "Nothing changed." };
    if (result.confirmedOrders > 0) {
      revalidatePath("/app/orders");
      revalidatePath("/app/kitchen");
      revalidatePath("/app/dashboard");
      const orders = result.confirmedOrders === 1 ? "1 waiting order was" : `${result.confirmedOrders} waiting orders were`;
      return { status: "ok", message: `Ordering settings saved. ${orders} confirmed and sent to the kitchen. Other changes apply to new orders only.` };
    }
    return { status: "ok", message: "Ordering settings saved. They apply to new orders only." };
  },
  { sensitive: true },
);

export const saveTaxModeAction = staffFormAction(
  "settings.saveTaxMode",
  async (ctx, fd) => {
    await saveTaxMode(ctx, formText(fd, "branchId"), formText(fd, "pricesIncludeTax") === "include");
    revalidatePath("/app/settings/billing");
    return { status: "ok", message: "Saved. This affects new orders only." };
  },
  { sensitive: true },
);

export const saveTaxDetailsAction = staffFormAction(
  "settings.saveTaxDetails",
  async (ctx, fd) => {
    const registered = formText(fd, "gstRegistered") === "yes";
    await saveTaxDetails(ctx, { gstRegistered: registered, legalName: formText(fd, "legalName"), gstin: formText(fd, "gstin") });
    const prices = formText(fd, "pricesIncludeTax");
    if (!registered) {
      // Nobody not registered has tax lines, so every outlet goes back to "tax is added at billing".
      for (const outlet of await listOutlets(ctx)) await saveTaxMode(ctx, outlet.id, false);
    } else if (prices) {
      // Asked only when GST is being turned on, for the outlet being looked at. Other outlets keep their own choice.
      await saveTaxMode(ctx, formText(fd, "branchId"), prices === "include");
    }
    revalidatePath("/app/settings/billing");
    revalidatePath("/app/dashboard");
    return {
      status: "ok",
      message: registered
        ? "GST details saved. Choose a tax rate for your menu items on the Menu screen."
        : "Saved. Your bills have no tax lines.",
    };
  },
  { sensitive: true },
);

export const addTaxRateAction = staffFormAction(
  "settings.addTaxRate",
  async (ctx, fd) => {
    const from = formText(fd, "validFrom");
    await addTaxRate(ctx, { name: formText(fd, "name"), ratePercent: formNumber(fd, "ratePercent", "the rate"), ...(from ? { validFrom: from } : {}) });
    revalidatePath("/app/settings/billing");
    return { status: "ok", message: "Tax rate added. Earlier bills keep the old rate." };
  },
  { sensitive: true },
);

export const saveServiceChargeAction = staffFormAction(
  "settings.saveServiceCharge",
  async (ctx, fd) => {
    await saveServiceCharge(ctx, formText(fd, "branchId"), {
      enabled: formBool(fd, "enabled"),
      ratePercent: formNumber(fd, "ratePercent", "the service charge"),
      taxable: formBool(fd, "taxable"),
    });
    revalidatePath("/app/settings/billing");
    return { status: "ok", message: "Service charge saved." };
  },
  { sensitive: true },
);

/* ---------- Public page ---------- */

export const savePublicPageAction = staffFormAction("settings.savePublicPage", async (ctx, fd) => {
  const social: Record<string, string> = {};
  for (const key of ["instagram", "facebook", "x", "website", "youtube"]) social[key] = formText(fd, `social_${key}`);
  await savePublicPageSettings(ctx, {
    published: formBool(fd, "published"),
    tagline: formText(fd, "tagline"),
    about: formText(fd, "about"),
    cuisine: formText(fd, "cuisine")
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean),
    themePreset: formText(fd, "themePreset"),
    accent: formText(fd, "accent"),
    accentCustom: formText(fd, "accentCustom") || undefined,
    socialLinks: social,
    showContact: formBool(fd, "showContact"),
    ...(fd.has("logoMediaId") ? { logoMediaId: formText(fd, "logoMediaId") || null } : {}),
    ...(fd.has("coverMediaId") ? { coverMediaId: formText(fd, "coverMediaId") || null } : {}),
  });
  revalidatePath("/app/settings/public-page");
  revalidateTags([publicPageTag(ctx.orgId)]);
  return { status: "ok", message: "Public page saved." };
});

/* ---------- Kitchen counters ---------- */

export const createStationAction = staffFormAction("settings.createStation", async (ctx, fd) => {
  const key = formText(fd, "key");
  await createStation(ctx, formText(fd, "branchId"), { name: formText(fd, "name"), ...(key ? { key } : {}) });
  revalidatePath("/app/settings/counters");
  return { status: "ok", message: "Counter added." };
});

export const renameStationAction = staffFormAction("settings.renameStation", async (ctx, fd) => {
  await renameStation(ctx, formText(fd, "stationId"), formText(fd, "name"));
  revalidatePath("/app/settings/counters");
  return { status: "ok", message: "Counter renamed." };
});

export const deleteStationAction = staffFormAction("settings.deleteStation", async (ctx, fd) => {
  await deleteStation(ctx, formText(fd, "stationId"));
  revalidatePath("/app/settings/counters");
  return { status: "ok", message: "Counter removed." };
});

/* ---------- Subscriptions & Lifecycle ---------- */

export const changePlanAction = staffFormAction("settings.changePlan", async (ctx, fd) => {
  const planSlug = formText(fd, "planSlug");
  const billingCycle = (formText(fd, "billingCycle") || "monthly") as "monthly" | "annual";
  const updated = await changeSubscriptionPlan(ctx, { planSlug, billingCycle });
  revalidatePath("/app/settings/subscription");
  revalidatePath("/app", "layout");
  return { status: "ok", message: `Your plan has been updated to ${updated.planName}.` };
});

export const requestDeletionAction = staffFormAction("settings.requestDeletion", async (ctx, fd) => {
  const reason = formText(fd, "reason");
  const confirmedName = formText(fd, "confirmedName");
  await requestTenantDeletion(ctx, { reason, confirmedName });
  revalidatePath("/app/settings/subscription");
  revalidatePath("/app", "layout");
  return { status: "ok", message: "Deletion scheduled with a 30-day grace period. You can cancel anytime before it expires." };
});

export const cancelDeletionAction = staffFormAction("settings.cancelDeletion", async (ctx) => {
  await cancelTenantDeletion(ctx);
  revalidatePath("/app/settings/subscription");
  revalidatePath("/app", "layout");
  return { status: "ok", message: "Deletion cancelled. Your restaurant is active." };
});

export const exportDataAction = staffFormAction("settings.exportData", async (ctx) => {
  await exportTenantData(ctx);
  return { status: "ok", message: "Data export compiled successfully." };
});

