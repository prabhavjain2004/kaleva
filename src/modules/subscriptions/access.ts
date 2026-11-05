import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import type { EntitlementEventType } from "@/modules/audit";
import { AppError } from "@/lib/errors";
import { branches } from "@/modules/tenancy/schema";
import { BILLING_DEFAULTS, readBillingConfig, type BillingConfig } from "./config";
import { recordEntitlementEvent } from "./events";
import { branchEntitlements, entitlementOverrides, plans, subscriptions } from "./schema";

/**
 * Access: what an outlet may use right now (PRD section 12.3, HLD_8.2.3).
 *
 * Nothing here is stored as a status. An outlet's state comes from two dates per product, `trial_ends_at` and
 * `paid_through`, and the grace setting, evaluated at the moment of the request:
 *
 *   trial / active  the product works
 *   grace           the core product ended less than `graceHours` ago: POS keeps working, add-ons are suspended
 *   expired         nothing new: the outlet is in restricted mode (history, exports and billing stay open)
 *
 * So the rules hold even when no background job has run. Add-ons need the core product to be trial or active.
 */
export type AccessState = "trial" | "active" | "grace" | "expired";
export type AccessMode = "full" | "grace" | "restricted";

export type EntitlementDates = {
  trialEndsAt: Date | null;
  paidThrough: Date | null;
};

export type ResolvedAccess = {
  state: AccessState;
  /** When the current trial or paid period ends. Null if the product was never held. */
  endsAt: Date | null;
  /** The deadline of the payment window, set only for the core product once its period has ended. */
  graceEndsAt: Date | null;
};

const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Works out the state of one product at one outlet. Pure. `kind` decides whether a payment window applies. */
export function resolveAccess(
  dates: EntitlementDates,
  kind: "core" | "addon",
  now: Date,
  graceHours: number,
): ResolvedAccess {
  const paid = dates.paidThrough?.getTime() ?? null;
  const trial = dates.trialEndsAt?.getTime() ?? null;
  const latest = Math.max(paid ?? -Infinity, trial ?? -Infinity);
  const endsAt = Number.isFinite(latest) ? new Date(latest) : null;
  const t = now.getTime();
  if (endsAt && latest > t) {
    return { state: paid !== null && paid > t ? "active" : "trial", endsAt, graceEndsAt: null };
  }
  if (kind === "core" && endsAt) {
    const graceEndsAt = new Date(latest + graceHours * HOUR_MS);
    if (t < graceEndsAt.getTime()) return { state: "grace", endsAt, graceEndsAt };
    return { state: "expired", endsAt, graceEndsAt };
  }
  return { state: "expired", endsAt, graceEndsAt: null };
}

export function modeOf(core: ResolvedAccess): AccessMode {
  if (core.state === "trial" || core.state === "active") return "full";
  if (core.state === "grace") return "grace";
  return "restricted";
}

export type ProductAccess = ResolvedAccess & {
  productId: string;
  slug: string;
  name: string;
  kind: "core" | "addon";
  source: string;
  trialEndsAt: Date | null;
  paidThrough: Date | null;
  /** The owner switched this add-on off. It keeps working until it ends and is then not renewed. */
  cancelled: boolean;
  /** True when a Super Admin override decides this product for the restaurant. */
  overridden: boolean;
  /** Whether the product can be used at this moment, after the core product is taken into account. */
  usable: boolean;
};

export type BranchAccess = {
  branchId: string;
  branchName: string;
  mode: AccessMode;
  core: ProductAccess | null;
  addons: ProductAccess[];
};

type Product = { id: string; slug: string; name: string; kind: "core" | "addon"; sellable: boolean; sortOrder: number };

export async function listActiveProducts(tx: Tx): Promise<Product[]> {
  const rows = await tx
    .select({ id: plans.id, slug: plans.slug, name: plans.name, kind: plans.kind, sellable: plans.sellable, sortOrder: plans.sortOrder })
    .from(plans)
    .where(eq(plans.active, true))
    .orderBy(asc(plans.sortOrder), asc(plans.name));
  return rows.map((r) => ({ ...r, kind: r.kind === "addon" ? "addon" : "core" }));
}

/** The one core subscription product. If several are active the first by order is used. */
export async function coreProduct(tx: Tx): Promise<Product> {
  const core = (await listActiveProducts(tx)).find((p) => p.kind === "core");
  if (!core) throw new Error("No active core product in the catalogue");
  return core;
}

async function recordEvent(
  tx: Tx,
  organizationId: string,
  branchId: string,
  productSlug: string,
  type: EntitlementEventType,
  detail: string | null,
  actorType: "system" | "staff" | "platform" = "system",
): Promise<void> {
  await recordEntitlementEvent(tx, organizationId, branchId, productSlug, type, detail, null, actorType);
}

/**
 * Makes sure an outlet has its core entitlement and any configured trial add-ons. Safe to call repeatedly and from two
 * requests at once: the inserts do nothing when the row exists. A restaurant's first outlet gets the trial. A later outlet
 * shares the restaurant's trial window, so adding outlets never restarts a free trial.
 */
export async function ensureBranchEntitlements(
  tx: Tx,
  organizationId: string,
  branchId: string,
  config: BillingConfig,
  now: Date,
): Promise<void> {
  const products = await listActiveProducts(tx);
  const core = products.find((p) => p.kind === "core");
  if (!core) return;
  const [existing] = await tx
    .select({ id: branchEntitlements.id })
    .from(branchEntitlements)
    .where(and(eq(branchEntitlements.branchId, branchId), eq(branchEntitlements.productId, core.id)))
    .limit(1);
  if (existing) return;

  const [org] = await tx
    .select({ n: sql<number>`count(*)::int`, firstTrial: sql<Date | null>`min(${branchEntitlements.trialEndsAt})` })
    .from(branchEntitlements)
    .where(eq(branchEntitlements.organizationId, organizationId));
  const trialEndsAt =
    (org?.n ?? 0) === 0
      ? config.trialDays > 0
        ? new Date(now.getTime() + config.trialDays * DAY_MS)
        : null
      : org?.firstTrial
        ? new Date(org.firstTrial)
        : null;

  // The one-row summary the Super Admin lists read. The daily sweep keeps it fresh afterwards.
  await tx
    .insert(subscriptions)
    .values({
      organizationId,
      planId: core.id,
      status: trialEndsAt ? "trial" : "expired",
      billingCycle: "monthly",
      currentPeriodStart: now,
      currentPeriodEnd: trialEndsAt ?? now,
      trialEndsAt,
    })
    .onConflictDoNothing();

  const trialAddons = products.filter((p) => p.kind === "addon" && config.trialAddons.includes(p.slug));
  const wanted = [core, ...trialAddons];
  for (const product of wanted) {
    const inserted = await tx
      .insert(branchEntitlements)
      .values({ organizationId, branchId, productId: product.id, source: "trial", trialEndsAt })
      .onConflictDoNothing()
      .returning({ id: branchEntitlements.id });
    if (inserted[0] && trialEndsAt) {
      await recordEvent(tx, organizationId, branchId, product.slug, "trial_started", `Trial until ${trialEndsAt.toISOString()}`);
    }
  }
}

type EntRow = {
  branchId: string;
  productId: string;
  source: string;
  trialEndsAt: Date | null;
  paidThrough: Date | null;
  cancelledAt: Date | null;
};

/** Pure: builds the access picture of one outlet from its rows. `overrides` maps product slug to forced on or off. */
export function buildBranchAccess(args: {
  branchId: string;
  branchName: string;
  products: Product[];
  rows: EntRow[];
  overrides: Map<string, boolean>;
  now: Date;
  graceHours: number;
}): BranchAccess {
  const { products, rows, overrides, now, graceHours } = args;
  const toAccess = (p: Product): ProductAccess | null => {
    const row = rows.find((r) => r.productId === p.id);
    const forced = overrides.get(p.slug);
    if (!row && forced === undefined) return null;
    const dates: EntitlementDates = { trialEndsAt: row?.trialEndsAt ?? null, paidThrough: row?.paidThrough ?? null };
    let resolved = resolveAccess(dates, p.kind, now, graceHours);
    if (forced === true) resolved = { state: "active", endsAt: resolved.endsAt, graceEndsAt: null };
    if (forced === false) resolved = { state: "expired", endsAt: resolved.endsAt, graceEndsAt: null };
    return {
      ...resolved,
      productId: p.id,
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      source: row?.source ?? "granted",
      trialEndsAt: dates.trialEndsAt,
      paidThrough: dates.paidThrough,
      cancelled: Boolean(row?.cancelledAt),
      overridden: forced !== undefined,
      usable: false,
    };
  };
  const coreProductRow = products.find((p) => p.kind === "core");
  const core = coreProductRow ? toAccess(coreProductRow) : null;
  const mode: AccessMode = core ? modeOf(core) : "restricted";
  if (core) core.usable = mode === "full" || mode === "grace";
  const addons = products
    .filter((p) => p.kind === "addon")
    .map(toAccess)
    .filter((a): a is ProductAccess => a !== null)
    .map((a) => ({ ...a, usable: mode === "full" && (a.state === "trial" || a.state === "active") }));
  return { branchId: args.branchId, branchName: args.branchName, mode, core, addons };
}

async function loadOverrides(tx: Tx, organizationId: string, slugs: string[]): Promise<Map<string, boolean>> {
  if (slugs.length === 0) return new Map();
  const rows = await tx
    .select({ key: entitlementOverrides.featureKey, enabled: entitlementOverrides.enabled })
    .from(entitlementOverrides)
    .where(
      and(
        eq(entitlementOverrides.organizationId, organizationId),
        eq(entitlementOverrides.kind, "entitlement"),
        inArray(entitlementOverrides.featureKey, slugs),
      ),
    );
  return new Map(rows.map((r) => [r.key, r.enabled]));
}

/** The access picture of one outlet. Creates the outlet's trial the first time it is looked at. */
export async function loadBranchAccess(
  tx: Tx,
  organizationId: string,
  branchId: string,
  now: Date = new Date(),
): Promise<BranchAccess> {
  const config = await readBillingConfig(tx).catch(() => BILLING_DEFAULTS);
  await ensureBranchEntitlements(tx, organizationId, branchId, config, now);
  const [branch] = await tx
    .select({ name: branches.name })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organizationId, organizationId)))
    .limit(1);
  const products = await listActiveProducts(tx);
  const rows = await tx.select().from(branchEntitlements).where(eq(branchEntitlements.branchId, branchId));
  const overrides = await loadOverrides(tx, organizationId, products.map((p) => p.slug));
  return buildBranchAccess({
    branchId,
    branchName: branch?.name ?? "",
    products,
    rows,
    overrides,
    now,
    graceHours: config.graceHours,
  });
}

/** Every active outlet of the restaurant, each with its access picture. */
export async function loadOrganizationAccess(
  tx: Tx,
  organizationId: string,
  branchFilter: readonly string[] | "*" = "*",
  now: Date = new Date(),
): Promise<{ outlets: BranchAccess[]; config: BillingConfig; products: Product[] }> {
  const config = await readBillingConfig(tx).catch(() => BILLING_DEFAULTS);
  const branchRows = await tx
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.organizationId, organizationId), eq(branches.status, "active")))
    .orderBy(asc(branches.createdAt));
  const wanted = branchFilter === "*" ? branchRows : branchRows.filter((b) => branchFilter.includes(b.id));
  for (const b of wanted) await ensureBranchEntitlements(tx, organizationId, b.id, config, now);
  const products = await listActiveProducts(tx);
  const rows = wanted.length
    ? await tx.select().from(branchEntitlements).where(inArray(branchEntitlements.branchId, wanted.map((b) => b.id)))
    : [];
  const overrides = await loadOverrides(tx, organizationId, products.map((p) => p.slug));
  const outlets = wanted.map((b) =>
    buildBranchAccess({
      branchId: b.id,
      branchName: b.name,
      products,
      rows: rows.filter((r) => r.branchId === b.id),
      overrides,
      now,
      graceHours: config.graceHours,
    }),
  );
  return { outlets, config, products };
}

/* ---------- Server-side gates (PRD section 12.3) ---------- */

export const SUBSCRIPTION_ENDED_REASON = "subscription_expired";

/**
 * New orders and new table sessions need the core product to be in its trial, paid or payment-window state. Once the window
 * closes the outlet is restricted: no new orders, but open tables can still be billed and closed, so no money is stranded.
 */
export async function assertPosAllowed(
  tx: Tx,
  organizationId: string,
  branchId: string,
  audience: "guest" | "staff" = "guest",
): Promise<void> {
  const access = await loadBranchAccess(tx, organizationId, branchId);
  if (access.mode !== "restricted") return;
  throw AppError.rule(
    audience === "guest"
      ? "Online ordering is paused for this restaurant right now. Please ask a member of staff."
      : "This outlet's subscription has ended, so new orders are paused. Open tables can still be billed and closed. Renew under Your plan to take new orders.",
    { reason: SUBSCRIPTION_ENDED_REASON },
  );
}

/** An add-on needs the core product to be trial or active (not in the payment window) and its own entitlement to be live. */
export async function assertAddonAllowed(
  tx: Tx,
  organizationId: string,
  productSlug: string,
  branchIds: readonly string[] | "*",
): Promise<void> {
  const { outlets } = await loadOrganizationAccess(tx, organizationId, branchIds);
  const live = outlets.some((o) => o.addons.some((a) => a.slug === productSlug && a.usable));
  if (live) return;
  const inGrace = outlets.some((o) => o.mode === "grace");
  throw AppError.rule(
    inGrace
      ? `The ${productSlug} module is paused until the subscription payment is made.`
      : `The ${productSlug} module is not active for this outlet. Switch it on under Your plan.`,
    { featureKey: productSlug },
  );
}

/** The core product must be usable (trial, active or in the payment window) for any core feature. */
export async function assertCoreAllowed(tx: Tx, organizationId: string, branchIds: string[] | "*"): Promise<void> {
  const { outlets } = await loadOrganizationAccess(tx, organizationId, branchIds);
  if (outlets.some((o) => o.mode !== "restricted")) return;
  throw AppError.rule("The subscription has ended. Renew under Your plan.", {
    reason: SUBSCRIPTION_ENDED_REASON,
  });
}
