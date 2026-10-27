import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n";
import { translateMenu } from "@/modules/translations";
import type { Tx } from "@/lib/db";
import { forPublicReader } from "@/lib/db/scope";
import {
  guestVisible,
  getFeaturedForGuests,
  loadEffectiveMenu,
  type EffectiveCategory,
  type EffectiveItem,
} from "@/modules/menu";
import { getMediaViews, type MediaView } from "@/modules/media";
import {
  findOutletByHandle,
  readCurrentHandle,
  readOutletHandles,
  readPublicPage,
  resolveHandle,
  type PublicPageView,
} from "@/modules/publicpage";
import { loadServiceCharge } from "@/modules/taxes";
import type { ScannedTable } from "@/modules/tables";
import {
  getBranchSettingsValues,
  listBranchDetails,
  loadOpenSchedule,
  readOrganization,
  type BranchDetails,
} from "@/modules/tenancy";
import { describeWeek, openStatus } from "./hours-text";

/**
 * The public reader (Tech_4.3.1, HLD_4.3.1). Everything a visitor can see comes through here, as plain objects with explicit
 * fields, never raw table rows. Reads run in a read-only transaction scoped to the restaurant that a verified handle or QR
 * code named, and every function returns only what is published. All values are JSON-safe so pages can cache them.
 */
export type PublicOutlet = {
  id: string;
  /** The outlet's address name under the restaurant (`/<handle>/<outlet>`), when it has one. */
  handle: string | null;
  name: string;
  address: string | null;
  city: string | null;
  timezone: string;
  open: boolean;
  openDetail: string;
  weekHours: { days: string; times: string }[];
  orderingEnabled: boolean;
  pricesIncludeTax: boolean;
};

export type PublicMenu = {
  categories: EffectiveCategory[];
  items: EffectiveItem[];
  media: Record<string, MediaView>;
  /** Featured dishes, in the owner's order. */
  featuredIds: string[];
  pricesIncludeTax: boolean;
  serviceCharge: { bps: number; taxable: boolean };
  timezone: string;
};

export type PublicBrand = {
  organizationId: string;
  name: string;
  handle: string;
  page: Omit<PublicPageView, "logoMediaId" | "coverMediaId" | "published">;
  logo: MediaView | null;
  cover: MediaView | null;
};

export type PublicRestaurant = {
  brand: PublicBrand;
  outlets: PublicOutlet[];
  /** The outlet this page is about. Null on the brand page of a restaurant with several outlets. */
  outlet: PublicOutlet | null;
  menu: PublicMenu | null;
};

export type PublicLookup =
  | { kind: "not_found" }
  | { kind: "redirect"; handle: string }
  | { kind: "ok"; data: PublicRestaurant };

function addressLine(b: BranchDetails): string | null {
  const parts = [b.addressLine1, b.addressLine2, b.postalCode ? `${b.city ?? ""} ${b.postalCode}`.trim() : b.city].filter(
    (p): p is string => !!p && p.trim() !== "",
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

async function buildOutlet(
  tx: Tx,
  branch: BranchDetails,
  handlesByBranch: Map<string, string>,
  now: Date,
): Promise<PublicOutlet> {
  const schedule = await loadOpenSchedule(tx, branch.id, branch.timezone, now);
  const settings = await getBranchSettingsValues(tx, branch.id);
  const status = openStatus(schedule.weekly, now, branch.timezone, { special: schedule.special, forceOpen: schedule.forceOpen });
  return {
    id: branch.id,
    handle: handlesByBranch.get(branch.id) ?? null,
    name: branch.name,
    address: addressLine(branch),
    city: branch.city,
    timezone: branch.timezone,
    open: status.open,
    openDetail: status.detail,
    weekHours: describeWeek(schedule.weekly),
    orderingEnabled: settings?.orderingEnabled ?? true,
    pricesIncludeTax: settings?.pricesIncludeTax ?? false,
  };
}

/** The menu a guest can read for one outlet right now: published, not hidden, inside its times. Sold-out dishes stay, marked. */
export async function loadPublicMenu(
  tx: Tx,
  branchId: string,
  now: Date,
  locale: Locale = DEFAULT_LOCALE,
): Promise<PublicMenu> {
  const effective = await loadEffectiveMenu(tx, branchId, now);
  // Names and descriptions in the guest's language where the restaurant has written them (Tech_9.7.2).
  const visible = await translateMenu(tx, locale, guestVisible(effective));
  const media = await getMediaViews(tx, visible.items.map((i) => i.imageAssetId));
  const featured = await getFeaturedForGuests(tx, branchId, now);
  const settings = await getBranchSettingsValues(tx, branchId);
  const charge = await loadServiceCharge(tx, branchId);
  return {
    categories: visible.categories,
    items: visible.items,
    media: Object.fromEntries(media),
    featuredIds: featured.map((i) => i.id),
    pricesIncludeTax: settings?.pricesIncludeTax ?? false,
    serviceCharge: { bps: charge.enabled ? charge.rateBp : 0, taxable: charge.taxable },
    timezone: effective.timezone,
  };
}

async function loadBrand(tx: Tx, organizationId: string, name: string, handle: string, page: PublicPageView): Promise<PublicBrand> {
  const media = await getMediaViews(tx, [page.logoMediaId, page.coverMediaId]);
  const { logoMediaId, coverMediaId, published: _published, ...rest } = page;
  return {
    organizationId,
    name,
    handle,
    page: rest,
    logo: logoMediaId ? (media.get(logoMediaId) ?? null) : null,
    cover: coverMediaId ? (media.get(coverMediaId) ?? null) : null,
  };
}

/**
 * A restaurant's public page (`/<handle>`) or one outlet's page (`/<handle>/<outlet>`). A retired handle answers with a
 * redirect to the current one. A page that is off, a restaurant that is not active, or an address that names nothing all
 * answer `not_found`, so a hidden page looks exactly like one that never existed (Tech_4.3.5).
 */
export async function loadPublicRestaurant(
  handleInput: string,
  outletHandle: string | null = null,
  now: Date = new Date(),
): Promise<PublicLookup> {
  const resolved = await resolveHandle(handleInput);
  if (!resolved) return { kind: "not_found" };
  if (resolved.redirect) return { kind: "redirect", handle: resolved.currentHandle };

  const org = await readOrganization({ orgId: resolved.organizationId });
  if (!org || org.status !== "active") return { kind: "not_found" };

  return forPublicReader(resolved.organizationId, async (tx): Promise<PublicLookup> => {
    const page = await readPublicPage(tx, resolved.organizationId);
    if (!page || !page.published) return { kind: "not_found" };
    const brand = await loadBrand(tx, resolved.organizationId, org.name, resolved.currentHandle, page);
    const branches = await listBranchDetails(tx);
    if (branches.length === 0) return { kind: "not_found" };
    const handlesByBranch = await readOutletHandles(tx);
    const outlets = await Promise.all(branches.map((b) => buildOutlet(tx, b, handlesByBranch, now)));

    let selected: PublicOutlet | null = null;
    if (outletHandle !== null) {
      const branchId = await findOutletByHandle(tx, outletHandle);
      selected = outlets.find((o) => o.id === branchId) ?? null;
      if (!selected) return { kind: "not_found" };
    } else if (outlets.length === 1) {
      selected = outlets[0] as PublicOutlet;
    }
    const menu = selected ? await loadPublicMenu(tx, selected.id, now) : null;
    return { kind: "ok", data: { brand, outlets, outlet: selected, menu } };
  });
}

/* ---------- The table menu (Tech_4.4.3) ---------- */

export type TableMenu = {
  brand: PublicBrand;
  outlet: PublicOutlet;
  table: { id: string; label: string };
  /** True for the Counter QR: no table, one order per guest, a small token (counter-service.md). */
  counter: boolean;
  menu: PublicMenu;
  /** Whether guests can order right now, and if not, why (UX_4.4.2). */
  ordering: { open: boolean; reason: "closed" | "off" | null };
};

/**
 * The menu for a scanned table. Like the public page, but for one table: it carries the table's name and whether ordering is
 * open right now. The page is never cached (Tech_4.1.3).
 */
export async function loadTableMenu(
  scanned: ScannedTable,
  now: Date = new Date(),
  locale: Locale = DEFAULT_LOCALE,
): Promise<TableMenu | null> {
  const org = await readOrganization({ orgId: scanned.organizationId });
  if (!org || org.status !== "active") return null;
  return forPublicReader(scanned.organizationId, async (tx) => {
    const page = await readPublicPage(tx, scanned.organizationId);
    if (!page) return null;
    const branches = await listBranchDetails(tx);
    const branch = branches.find((b) => b.id === scanned.branchId);
    if (!branch) return null;
    const handlesByBranch = await readOutletHandles(tx);
    const outlet = await buildOutlet(tx, branch, handlesByBranch, now);
    const menu = await loadPublicMenu(tx, branch.id, now, locale);
    const handle = (await readCurrentHandle(tx, scanned.organizationId)) ?? "";
    const brand = await loadBrand(tx, scanned.organizationId, org.name, handle, page);
    const reason = !outlet.orderingEnabled ? "off" : !outlet.open ? "closed" : null;
    return {
      brand,
      outlet,
      table: { id: scanned.tableId, label: scanned.label },
      counter: scanned.kind === "walk_up",
      menu,
      ordering: { open: reason === null, reason },
    };
  });
}
