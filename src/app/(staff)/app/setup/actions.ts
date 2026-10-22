"use server";

import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { formBool, formNumber, formNumberOr, formStrings, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { completeStep, saveProfile, stepDefinition, type StepId } from "@/modules/onboarding";
import { getOutletSettings, listOutlets, saveHours, saveOrderingSettings, saveOutletDetails, saveTaxMode } from "@/modules/outlets";
import { setHandle } from "@/modules/publicpage";
import { createStation, listStations, slugKey } from "@/modules/stations";
import { bulkCreateTables, countTablesWithLiveQr, createArea, listAreas } from "@/modules/tables";
import { saveTaxDetails } from "@/modules/taxes";
import { forTenant } from "@/modules/access";

/**
 * The onboarding wizard's Server Actions (Tech_2.1.1). Each step saves what was entered through the same services the
 * Settings screens use, marks the step done, and sends the person straight to the next step. Nothing here is special:
 * everything can be changed later in Settings.
 */
async function next(ctx: Parameters<typeof completeStep>[0], step: StepId, status: "done" | "skipped" = "done"): Promise<never> {
  const { next: following } = await completeStep(ctx, step, status);
  redirect(following ? `/app/setup?step=${following}` : "/app/dashboard");
}

async function firstOutlet(ctx: Parameters<typeof listOutlets>[0]) {
  const outlets = await listOutlets(ctx);
  const first = outlets[0];
  if (!first) throw AppError.notFound("We could not find your outlet.");
  return first;
}

export const skipStepAction = staffFormAction("setup.skipStep", async (ctx, fd) => {
  const step = formText(fd, "step");
  if (!stepDefinition(step)) throw AppError.notFound("We could not find that step.");
  await next(ctx, step as StepId, "skipped");
});

export const saveAboutStepAction = staffFormAction("setup.saveAbout", async (ctx, fd) => {
  const handle = formText(fd, "handle").trim();
  if (!handle) throw AppError.validation("Choose your page address.", { handle: ["Choose your page address."] });
  await saveProfile(ctx, {
    name: formText(fd, "name"),
    venueType: formText(fd, "venueType") || undefined,
    outletBand: formText(fd, "outletBand") || undefined,
    menuSameness: formText(fd, "menuSameness") || undefined,
  });
  await setHandle(ctx, handle);
  await next(ctx, "about");
});

export const saveOutletStepAction = staffFormAction("setup.saveOutlet", async (ctx, fd) => {
  const outlet = await firstOutlet(ctx);
  await saveOutletDetails(ctx, outlet.id, {
    name: formText(fd, "name") || outlet.name,
    timezone: formText(fd, "timezone") || outlet.timezone,
    businessDayCutoff: outlet.businessDayCutoff,
    addressLine1: formText(fd, "addressLine1") || null,
    addressLine2: outlet.addressLine2,
    city: formText(fd, "city") || null,
    state: formText(fd, "state") || null,
    postalCode: formText(fd, "postalCode") || null,
  });
  const hours = formText(fd, "payload");
  if (hours) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(hours);
    } catch {
      throw AppError.validation("The opening hours could not be read. Reload the page and try again.");
    }
    const intervals = (parsed as { intervals?: unknown } | null)?.intervals;
    if (intervals !== undefined && !Array.isArray(intervals)) {
      throw AppError.validation("The opening hours could not be read. Reload the page and try again.");
    }
    await saveHours(ctx, outlet.id, (intervals ?? []) as Array<{ weekday: number; opensAt: string; closesAt: string }>);
  }
  await next(ctx, "outlet");
});

export const saveKitchenStepAction = staffFormAction("setup.saveKitchen", async (ctx, fd) => {
  const outlet = await firstOutlet(ctx);
  const prepStyle = formText(fd, "prepStyle") === "several_counters" ? "several_counters" : "one_kitchen";
  await saveProfile(ctx, { prepStyle });
  if (prepStyle === "several_counters") {
    const names = [
      ...formStrings(fd, "counter"),
      ...formText(fd, "moreCounters")
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean),
    ];
    const existing = new Set((await listStations(ctx, outlet.id)).map((s) => s.key));
    for (const name of new Set(names)) {
      const key = slugKey(name);
      if (existing.has(key)) continue;
      await createStation(ctx, outlet.id, { name });
      existing.add(key);
    }
  }
  const current = (await getOutletSettings(ctx, outlet.id)).settings;
  await saveOrderingSettings(ctx, outlet.id, {
    orderConfirmationRequired: formBool(fd, "orderConfirmationRequired"),
    confirmationTimeoutMinutes: current.confirmationTimeoutMinutes,
    orderingEnabled: current.orderingEnabled,
    staleSessionAlertHours: current.staleSessionAlertHours,
  });
  await next(ctx, "kitchen");
});

export const saveTablesStepAction = staffFormAction("setup.saveTables", async (ctx, fd) => {
  const outlet = await firstOutlet(ctx);
  const existing = await forTenant(ctx, (tx) => countTablesWithLiveQr(tx));
  if (existing === 0) {
    const count = formNumber(fd, "count", "the number of tables");
    if (count < 1 || count > 200) {
      throw AppError.validation("Enter a number from 1 to 200.", { count: ["Enter a number from 1 to 200."] });
    }
    const areaName = formText(fd, "area").trim();
    let areaId: string | null = null;
    if (areaName) {
      const known = (await listAreas(ctx, outlet.id)).find((a) => a.name.toLowerCase() === areaName.toLowerCase());
      areaId = known ? known.id : (await createArea(ctx, outlet.id, areaName)).id;
    }
    await bulkCreateTables(ctx, outlet.id, { prefix: "Table ", from: 1, to: count, seats: formNumberOr(fd, "seats", 4), areaId });
  }
  await next(ctx, "tables");
});

export const saveTaxesStepAction = staffFormAction("setup.saveTaxes", async (ctx, fd) => {
  const outlet = await firstOutlet(ctx);
  const registered = formText(fd, "gstRegistered") === "yes";
  await saveTaxDetails(ctx, { gstRegistered: registered, legalName: formText(fd, "legalName"), gstin: formText(fd, "gstin") });
  await saveTaxMode(ctx, outlet.id, formText(fd, "pricesIncludeTax") === "include");
  await next(ctx, "taxes");
});

export const saveTeamStepAction = staffFormAction("setup.saveTeam", async (ctx, fd) => {
  const size = formText(fd, "teamSize");
  await saveProfile(ctx, { teamSize: size || undefined });
  await next(ctx, "team");
});
