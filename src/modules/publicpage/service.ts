import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { ACCENT_CHOICES, THEME_PRESET_IDS, validateCustomAccent, type AccentId, type ThemePresetId } from "@/lib/restaurant-theme";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { can, canAdminOnly, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { assertOwnMedia } from "@/modules/media";
import { assertBranchVisible } from "@/modules/tenancy";
import { slugify, suggestHandles, validateHandle } from "./handle-rules";
import { handles, publicPageSettings } from "./schema";

/**
 * Public identity (PRD_2.3, Tech_2.3). Every restaurant has one unique, case-insensitive handle that becomes its address,
 * `domain/<handle>`. Outlets have an address inside it. A changed handle keeps its old row so the old address redirects.
 */
export type HandleAvailability =
  | { status: "available"; handle: string }
  | { status: "taken"; handle: string; suggestions: string[] }
  | { status: "yours"; handle: string }
  | { status: "invalid"; message: string; suggestions: string[] };

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

function requirePageManager(ctx: TenantContext): void {
  if (ctx.kind !== "admin" && !can(ctx, "settings.manage")) {
    throw AppError.forbidden("You do not have access to the public page. Ask an Admin to update your access level.");
  }
}

/** Whether a handle is free. Public rows are readable by design (resolving an address), so this runs without a tenant. */
async function lookupHandle(tx: Tx, handle: string) {
  const [row] = await tx
    .select({ organizationId: handles.organizationId, isCurrent: handles.isCurrent })
    .from(handles)
    .where(and(eq(sql`lower(${handles.handle})`, handle), eq(handles.kind, "organization")))
    .limit(1);
  return row ?? null;
}

/**
 * Answers whether a handle can be used, with suggestions when it cannot (Tech_2.3.2). Rate limited. Needs a signed-in
 * person but no particular permission: it only reveals whether an address is taken, which is public anyway.
 */
export async function checkHandleAvailability(
  input: { handle: string; city?: string | undefined; currentOrganizationId?: string | undefined },
  limiterKey: string,
): Promise<HandleAvailability> {
  await enforceRateLimit(RULES.handleCheck, limiterKey);
  const check = validateHandle(input.handle);
  if (!check.ok) {
    return { status: "invalid", message: check.message, suggestions: [] };
  }
  const found = await withScope({}, (tx) => lookupHandle(tx, check.handle));
  if (!found) return { status: "available", handle: check.handle };
  if (input.currentOrganizationId && found.organizationId === input.currentOrganizationId && found.isCurrent) {
    return { status: "yours", handle: check.handle };
  }
  const options = { city: input.city };
  const candidates = suggestHandles(check.handle, options);
  const free: string[] = [];
  for (const c of candidates) {
    if (!(await withScope({}, (tx) => lookupHandle(tx, c)))) free.push(c);
  }
  return { status: "taken", handle: check.handle, suggestions: free };
}

export type ResolvedHandle =
  | { organizationId: string; currentHandle: string; redirect: boolean }
  | null;

/** Resolves an address to its organisation. `redirect` is true for a retired handle (send the visitor to `currentHandle`). */
export async function resolveHandle(input: string): Promise<ResolvedHandle> {
  const handle = input.trim().toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle) || handle.length > 40) return null;
  return withScope({}, async (tx) => {
    const found = await lookupHandle(tx, handle);
    if (!found) return null;
    const [current] = await tx
      .select({ handle: handles.handle })
      .from(handles)
      .where(and(eq(handles.organizationId, found.organizationId), eq(handles.kind, "organization"), eq(handles.isCurrent, true)))
      .limit(1);
    if (!current) return null;
    return { organizationId: found.organizationId, currentHandle: current.handle, redirect: !found.isCurrent };
  });
}

/** Inserts the first handle for a new restaurant. Used by onboarding; throws on a clash so the caller can suggest others. */
export async function insertOrganizationHandle(tx: Tx, organizationId: string, handle: string): Promise<void> {
  await tx.insert(handles).values({ organizationId, handle, kind: "organization", isCurrent: true });
}

/** The restaurant's current address, read inside an existing transaction (used by the go-live checklist). */
export async function readCurrentHandle(tx: Tx, organizationId: string): Promise<string | null> {
  const [row] = await tx
    .select({ handle: handles.handle })
    .from(handles)
    .where(and(eq(handles.kind, "organization"), eq(handles.isCurrent, true), eq(handles.organizationId, organizationId)))
    .limit(1);
  return row?.handle ?? null;
}

export const getCurrentHandle = defineService("publicpage.getCurrentHandle", async (ctx: TenantContext): Promise<string | null> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view")) throw AppError.forbidden();
  return forTenant(ctx, (tx) => readCurrentHandle(tx, ctx.orgId));
});

/**
 * Chooses or changes the restaurant's handle. The old handle keeps redirecting (a retired row). Admin or someone with
 * settings management. Audited with the old and new value.
 */
export const setHandle = defineService("publicpage.setHandle", async (ctx: TenantContext, input: string): Promise<{ handle: string }> => {
  requirePageManager(ctx);
  const check = validateHandle(input);
  if (!check.ok) throw AppError.validation(check.message, { handle: [check.message] });
  try {
    return await forTenant(ctx, async (tx) => {
      const [current] = await tx
        .select()
        .from(handles)
        .where(and(eq(handles.kind, "organization"), eq(handles.isCurrent, true), eq(handles.organizationId, ctx.orgId)))
        .limit(1);
      if (current?.handle === check.handle) return { handle: check.handle };
      // An address this restaurant used before can be taken back.
      const [mine] = await tx
        .select()
        .from(handles)
        .where(and(eq(handles.kind, "organization"), eq(sql`lower(${handles.handle})`, check.handle), eq(handles.organizationId, ctx.orgId)))
        .limit(1);
      if (current) await tx.update(handles).set({ isCurrent: false, updatedAt: new Date() }).where(eq(handles.id, current.id));
      if (mine) await tx.update(handles).set({ isCurrent: true, updatedAt: new Date() }).where(eq(handles.id, mine.id));
      else await tx.insert(handles).values({ organizationId: ctx.orgId, handle: check.handle, kind: "organization", isCurrent: true });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: current ? "handle.changed" : "handle.claimed",
        entity: { type: "handle", id: check.handle },
        before: current ? { handle: current.handle } : undefined,
        after: { handle: check.handle },
        requestId: ctx.requestId ?? null,
      });
      return { handle: check.handle };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw AppError.conflict("That address is taken. Try another.");
    throw error;
  }
});

/** An outlet's address name inside the restaurant (`domain/<handle>/<outlet>`), unique within the restaurant. */
export async function ensureOutletHandle(tx: Tx, organizationId: string, branchId: string, name: string): Promise<string> {
  const [existing] = await tx.select({ handle: handles.handle }).from(handles).where(and(eq(handles.branchId, branchId), eq(handles.kind, "outlet"), eq(handles.isCurrent, true))).limit(1);
  if (existing) return existing.handle;
  const base = slugify(name).padEnd(3, "x").slice(0, 36) || "outlet";
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!validateHandle(candidate).ok) continue;
    const [clash] = await tx.select({ id: handles.id }).from(handles).where(and(eq(handles.organizationId, organizationId), eq(handles.kind, "outlet"), eq(sql`lower(${handles.handle})`, candidate))).limit(1);
    if (clash) continue;
    await tx.insert(handles).values({ organizationId, handle: candidate, kind: "outlet", branchId, isCurrent: true });
    return candidate;
  }
  throw new Error("Could not find a free outlet address");
}

export const setOutletHandle = defineService("publicpage.setOutletHandle", async (ctx: TenantContext, branchId: string, input: string): Promise<{ handle: string }> => {
  requirePageManager(ctx);
  const handle = input.trim().toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle) || handle.length < 3 || handle.length > 40) {
    throw AppError.validation("Use 3 to 40 letters, numbers and dashes.", { handle: ["Use 3 to 40 letters, numbers and dashes."] });
  }
  try {
    return await forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [current] = await tx.select().from(handles).where(and(eq(handles.branchId, branchId), eq(handles.kind, "outlet"), eq(handles.isCurrent, true))).limit(1);
      if (current?.handle === handle) return { handle };
      if (current) await tx.update(handles).set({ isCurrent: false, updatedAt: new Date() }).where(eq(handles.id, current.id));
      await tx.insert(handles).values({ organizationId: ctx.orgId, handle, kind: "outlet", branchId, isCurrent: true });
      await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "outlet_handle.set", entity: { type: "handle", id: handle }, before: current ? { handle: current.handle } : undefined, after: { handle }, requestId: ctx.requestId ?? null });
      return { handle };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw AppError.conflict("Another outlet already uses that address. Try another.");
    throw error;
  }
});

/* ---------- Public page settings ---------- */

export type PublicPageView = {
  published: boolean;
  tagline: string;
  about: string;
  cuisine: string[];
  themePreset: ThemePresetId;
  accent: AccentId | "custom";
  accentCustom: string | null;
  socialLinks: Record<string, string>;
  showContact: boolean;
  /** Pictures from the media library (Tech_3.3). */
  logoMediaId: string | null;
  coverMediaId: string | null;
};

function toView(r: typeof publicPageSettings.$inferSelect): PublicPageView {
  return {
    published: r.published,
    tagline: r.tagline,
    about: r.about,
    cuisine: r.cuisine,
    themePreset: r.themePreset as ThemePresetId,
    accent: r.accent as AccentId | "custom",
    accentCustom: r.accentCustom,
    socialLinks: r.socialLinks,
    showContact: r.showContact,
    logoMediaId: r.logoMediaId,
    coverMediaId: r.coverMediaId,
  };
}

export async function insertPublicPageSettings(tx: Tx, organizationId: string): Promise<void> {
  await tx.insert(publicPageSettings).values({ organizationId }).onConflictDoNothing();
}

export const getPublicPageSettings = defineService("publicpage.getPublicPageSettings", async (ctx: TenantContext): Promise<PublicPageView> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view")) throw AppError.forbidden();
  return forTenant(ctx, async (tx) => {
    const [row] = await tx.select().from(publicPageSettings).where(eq(publicPageSettings.organizationId, ctx.orgId)).limit(1);
    if (!row) throw AppError.notFound("We could not find the public page settings.");
    return toView(row);
  });
});

const SOCIAL_KEYS = ["instagram", "facebook", "x", "website", "youtube"] as const;

export const publicPageSchema = z.object({
  published: z.boolean(),
  tagline: z.string().trim().max(100),
  about: z.string().trim().max(1000),
  cuisine: z.array(z.string().trim().min(1).max(30)).max(6),
  themePreset: z.enum(THEME_PRESET_IDS as [ThemePresetId, ...ThemePresetId[]]),
  accent: z.union([z.enum(Object.keys(ACCENT_CHOICES) as [AccentId, ...AccentId[]]), z.literal("custom")]),
  accentCustom: z.string().trim().optional(),
  socialLinks: z.record(z.string(), z.string().trim().max(200)).default({}),
  showContact: z.boolean(),
  /** Left out means keep the current picture; null removes it. */
  logoMediaId: z.string().nullable().optional(),
  coverMediaId: z.string().nullable().optional(),
});

/** The accent is validated for contrast on the server (Tech_2.3.3). A custom colour that cannot carry readable text is refused. */
export const savePublicPageSettings = defineService("publicpage.savePublicPageSettings", async (ctx: TenantContext, raw: unknown): Promise<PublicPageView> => {
  requirePageManager(ctx);
  const parsed = publicPageSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fields[i.path.join(".") || "_"] ??= []).push(i.message);
    throw AppError.validation("Check the highlighted fields.", fields);
  }
  const v = parsed.data;
  let accentCustom: string | null = null;
  if (v.accent === "custom") {
    const r = validateCustomAccent(v.accentCustom ?? "");
    if (!r.ok) throw AppError.validation(r.reason, { accentCustom: [r.reason] });
    accentCustom = r.accent;
  }
  const social: Record<string, string> = {};
  for (const [k, link] of Object.entries(v.socialLinks)) {
    if (!(SOCIAL_KEYS as readonly string[]).includes(k) || !link) continue;
    try {
      const url = new URL(link);
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("scheme");
      social[k] = url.toString();
    } catch {
      throw AppError.validation("Enter a full web address that starts with https://.", { [`socialLinks.${k}`]: ["Enter a full web address that starts with https://."] });
    }
  }
  return forTenant(ctx, async (tx) => {
    const [before] = await tx.select().from(publicPageSettings).where(eq(publicPageSettings.organizationId, ctx.orgId)).limit(1);
    if (!before) throw AppError.notFound("We could not find the public page settings.");
    // A logo or cover must be one of this restaurant's own pictures.
    await assertOwnMedia(tx, v.logoMediaId);
    await assertOwnMedia(tx, v.coverMediaId);
    const [row] = await tx
      .update(publicPageSettings)
      .set({ ...(v.logoMediaId !== undefined ? { logoMediaId: v.logoMediaId } : {}), ...(v.coverMediaId !== undefined ? { coverMediaId: v.coverMediaId } : {}), published: v.published, tagline: v.tagline, about: v.about, cuisine: v.cuisine, themePreset: v.themePreset, accent: v.accent, accentCustom, socialLinks: social, showContact: v.showContact, updatedAt: new Date() })
      .where(eq(publicPageSettings.organizationId, ctx.orgId))
      .returning();
    if (!row) throw AppError.notFound();
    await audit(tx, { organizationId: ctx.orgId, actor: { type: "staff", id: ctx.userId }, action: "public_page.updated", entity: { type: "organization", id: ctx.orgId }, before: { published: before.published, themePreset: before.themePreset, accent: before.accent }, after: { published: row.published, themePreset: row.themePreset, accent: row.accent }, requestId: ctx.requestId ?? null });
    return toView(row);
  });
});

export { canAdminOnly };

/** Each outlet's current address name, for outlet pages (`domain/<handle>/<outlet>`). Read inside an existing scoped transaction. */
export async function readOutletHandles(tx: Tx): Promise<Map<string, string>> {
  const rows = await tx
    .select({ branchId: handles.branchId, handle: handles.handle })
    .from(handles)
    .where(and(eq(handles.kind, "outlet"), eq(handles.isCurrent, true)));
  const map = new Map<string, string>();
  for (const r of rows) if (r.branchId) map.set(r.branchId, r.handle);
  return map;
}

/** The outlet a current outlet address names, or null. The address is lower-cased first. */
export async function findOutletByHandle(tx: Tx, input: string): Promise<string | null> {
  const handle = input.trim().toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle) || handle.length > 40) return null;
  const [row] = await tx
    .select({ branchId: handles.branchId })
    .from(handles)
    .where(and(eq(handles.kind, "outlet"), eq(handles.isCurrent, true), eq(sql`lower(${handles.handle})`, handle)))
    .limit(1);
  return row?.branchId ?? null;
}

/** The page settings of a restaurant inside an existing scoped transaction, for the public reader (Tech_4.3.1). */
export async function readPublicPage(tx: Tx, organizationId: string): Promise<PublicPageView | null> {
  const [row] = await tx.select().from(publicPageSettings).where(eq(publicPageSettings.organizationId, organizationId)).limit(1);
  return row ? toView(row) : null;
}

/** Every restaurant page that is turned on, for the sitemap. Runs across restaurants, so it uses the system scope (Tech_4.1.4). */
export async function listPublishedHandles(limit = 5000): Promise<{ handle: string; updatedAt: Date }[]> {
  return withScope({ system: true }, (tx) =>
    tx
      .select({ handle: handles.handle, updatedAt: publicPageSettings.updatedAt })
      .from(handles)
      .innerJoin(publicPageSettings, eq(publicPageSettings.organizationId, handles.organizationId))
      .where(and(eq(handles.kind, "organization"), eq(handles.isCurrent, true), eq(publicPageSettings.published, true)))
      .orderBy(handles.handle)
      .limit(limit),
  );
}
