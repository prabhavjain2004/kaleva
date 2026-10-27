"use server";

import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import { formBool, formStrings, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import "@/modules/menu";
import { completeStep, getOnboarding, saveProfile, stepDefinition, wantsCounter, wantsTables, type StepId } from "@/modules/onboarding";
import { getOutletSettings, listOutlets, saveHours, saveOrderingSettings, saveOutletDetails, saveTaxMode } from "@/modules/outlets";
import { setHandle } from "@/modules/publicpage";
import { createStation, listStations, slugKey } from "@/modules/stations";
import { bulkCreateTableGroups, createArea, createCounterQr, listAreas, listTables } from "@/modules/tables";
import { readTableGroups, type TableGroupDraft } from "@/modules/tables/client";
import { saveTaxDetails } from "@/modules/taxes";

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
    serviceStyle: formText(fd, "serviceStyle") || undefined,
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

/** The Tables step sends its rows as JSON. Anything that is not a list of rows reads as no rows, never as a crash. */
function readDrafts(raw: string): TableGroupDraft[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw AppError.validation("The tables could not be read. Reload the page and try again.");
  }
  if (!Array.isArray(parsed)) throw AppError.validation("The tables could not be read. Reload the page and try again.");
  const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
  return parsed.map((r: Record<string, unknown> | null) => ({ count: text(r?.count), seats: text(r?.seats), area: text(r?.area) }));
}

export const saveTablesStepAction = staffFormAction("setup.saveTables", async (ctx, fd) => {
  const outlet = await firstOutlet(ctx);
  const { profile } = await getOnboarding(ctx);
  // A counter restaurant gets its one QR code and no tables. A restaurant with both gets both (counter-service.md D1).
  if (wantsCounter(profile.serviceStyle)) await createCounterQr(ctx, outlet.id);
  if (!wantsTables(profile.serviceStyle)) await next(ctx, "tables");
  // Only real tables count here: the Counter QR is not a table.
  const existing = (await listTables(ctx, outlet.id)).filter((t) => t.hasLiveQr).length;
  if (existing === 0) {
    const read = readTableGroups(readDrafts(formText(fd, "groups")));
    if ("error" in read) throw AppError.validation(read.error, { groups: [read.error] });
    const areaIds = new Map<string, string>();
    const known = await listAreas(ctx, outlet.id);
    const groups = [];
    for (const g of read.groups) {
      let areaId: string | null = null;
      if (g.area) {
        const key = g.area.toLowerCase();
        areaId = areaIds.get(key) ?? known.find((a) => a.name.toLowerCase() === key)?.id ?? (await createArea(ctx, outlet.id, g.area)).id;
        areaIds.set(key, areaId);
      }
      groups.push({ count: g.count, seats: g.seats, areaId });
    }
    await bulkCreateTableGroups(ctx, outlet.id, { prefix: "Table ", from: 1, groups });
  }
  await next(ctx, "tables");
});

export const saveTaxesStepAction = staffFormAction("setup.saveTaxes", async (ctx, fd) => {
  const outlet = await firstOutlet(ctx);
  const registered = formText(fd, "gstRegistered") === "yes";
  await saveTaxDetails(ctx, { gstRegistered: registered, legalName: formText(fd, "legalName"), gstin: formText(fd, "gstin") });
  // The prices question is only asked of a registered restaurant. Anyone else has no tax lines, so it is always "added at billing".
  await saveTaxMode(ctx, outlet.id, registered && formText(fd, "pricesIncludeTax") === "include");
  await next(ctx, "taxes");
});

/** The menu is built on the Menu screen. This only moves on, and the service refuses until a published dish exists. */
export const saveMenuStepAction = staffFormAction("setup.saveMenu", async (ctx) => {
  await next(ctx, "menu");
});

export const saveTeamStepAction = staffFormAction("setup.saveTeam", async (ctx, fd) => {
  const size = formText(fd, "teamSize");
  await saveProfile(ctx, { teamSize: size || undefined });
  await next(ctx, "team");
});
