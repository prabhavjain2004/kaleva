import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { readCurrentHandle } from "@/modules/publicpage";
import { countTablesWithLiveQr } from "@/modules/tables";
import { countHourIntervals, countOutlets, getOrganizationProfile } from "@/modules/tenancy";

/**
 * The go-live checklist (Tech_2.7.1). Every item is worked out from real data each time it is read, with no stored flags that
 * could go stale. The menu and the test order live in later phases: they register a probe when they are built, and until then
 * their items show as not done with no button, because the screen they point at does not exist yet.
 */
export type ChecklistItemId = "name" | "outlet" | "address" | "hours" | "tables" | "menu" | "tax" | "test";

export type ChecklistItem = {
  id: ChecklistItemId;
  title: string;
  hint: string;
  /** The exact screen that completes the item, or null while that screen has not been built. */
  href: string | null;
  required: boolean;
  done: boolean;
};

export type Checklist = {
  items: ChecklistItem[];
  doneCount: number;
  total: number;
  ready: boolean;
  /** The restaurant's page address, shown on the "ready" card. */
  handle: string | null;
};

type Probe = (tx: Tx) => Promise<boolean>;
const probes = new Map<ChecklistItemId, Probe>();

/** Phase 3 registers "menu" (a published item exists). Phase 4 registers "test" (a test order was completed). */
export function registerChecklistProbe(id: "menu" | "test", probe: Probe): void {
  probes.set(id, probe);
}

async function probeOrFalse(id: ChecklistItemId, tx: Tx): Promise<boolean> {
  const probe = probes.get(id);
  return probe ? probe(tx) : false;
}

/** True when a guest could see at least one dish. False while the menu module has not registered its probe, so callers fail closed. */
export function hasPublishedMenu(tx: Tx): Promise<boolean> {
  return probeOrFalse("menu", tx);
}

export const getSetupChecklist = defineService("onboarding.getSetupChecklist", async (ctx: TenantContext): Promise<Checklist> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view")) throw AppError.forbidden();
  return forTenant(ctx, async (tx) => {
    const [profile, outlets, hoursCount, liveTables, handle, menu, test] = await Promise.all([
      getOrganizationProfile(tx, ctx.orgId),
      countOutlets(tx),
      countHourIntervals(tx),
      countTablesWithLiveQr(tx),
      readCurrentHandle(tx, ctx.orgId),
      probeOrFalse("menu", tx),
      probeOrFalse("test", tx),
    ]);
    if (!profile) throw AppError.notFound("We could not find that restaurant.");
    const items: ChecklistItem[] = [
      { id: "name", title: "Restaurant name", hint: "Shown to guests on your page and on every bill.", href: "/app/settings", required: true, done: profile.name.trim().length >= 2 },
      { id: "outlet", title: "Outlet details", hint: "Add the city and address of your outlet.", href: "/app/settings/outlets", required: true, done: outlets > 0 },
      { id: "address", title: "Page address", hint: "Choose the web address guests will use.", href: "/app/settings", required: true, done: handle !== null },
      { id: "hours", title: "Opening hours", hint: "Guests see when you are open. Skip this to stay open all day.", href: "/app/settings/outlets", required: false, done: hoursCount > 0 },
      { id: "tables", title: "Tables and QR codes", hint: "Add your tables and print a QR code for each.", href: "/app/tables", required: true, done: liveTables > 0 },
      { id: "menu", title: "Menu", hint: "Publish at least one item so guests can order.", href: probes.has("menu") ? "/app/menu" : null, required: true, done: menu },
      { id: "tax", title: "Taxes", hint: "Tell us whether you are registered for GST.", href: "/app/settings/billing", required: true, done: profile.taxDecisionAt !== null },
      { id: "test", title: "Test order", hint: "Place an order from your own phone and watch it arrive.", href: probes.has("test") ? "/app/setup/test" : null, required: true, done: test },
    ];
    const doneCount = items.filter((i) => i.done).length;
    return { items, doneCount, total: items.length, ready: items.filter((i) => i.required).every((i) => i.done), handle };
  });
});
