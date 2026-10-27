import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { uuidv7 } from "@/lib/id";
import { forTenant, seedDefaultSets, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { setUpNewOutlet } from "@/modules/outlets";
import { insertPublicPageSettings } from "@/modules/publicpage";
import {
  createBranchRow,
  createMembership,
  createOrganizationRow,
  getOrganizationProfile,
  setOutletMode,
  updateOrganizationProfile,
  type OrganizationProfile,
} from "@/modules/tenancy";
import { hasPublishedMenu } from "./checklist";
import { onboardingEvents, onboardingProgress } from "./schema";
import {
  MENU_SAMENESS_VALUES,
  MENU_START_VALUES,
  OUTLET_BAND_VALUES,
  PREP_STYLE_VALUES,
  SERVICE_STYLE_VALUES,
  TEAM_SIZE_VALUES,
  VENUE_TYPE_VALUES,
  describeMinutesLeft,
  isStepComplete,
  minutesLeft,
  nextStep,
  stepDefinition,
  visibleSteps,
  type StepId,
  type StepStatus,
} from "./steps";

/**
 * Creating a restaurant (Tech_2.1.4): one transaction makes the organisation, its first outlet,
 * the creator as the Owner (an Admin), the starter access levels copied from the templates, the outlet's settings,
 * its default kitchen counter and service-charge row, an empty public page and the onboarding progress row.
 * Row-level security allows the inserts because the transaction is scoped to the new id first.
 */
export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Enter the restaurant name.").max(80),
  outletName: z.string().trim().min(2).max(80).optional(),
  timezone: z.string().max(60).optional(),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const createOrganization = defineService(
  "onboarding.createOrganization",
  async (userId: string, raw: unknown): Promise<{ organizationId: string; branchId: string }> => {
    const parsed = createOrganizationSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppError.validation("Check the highlighted fields.", {
        name: parsed.error.issues.map((i) => i.message),
      });
    }
    const orgId = uuidv7();
    return withScope({ orgId, userId, branchIds: "*" }, async (tx) => {
      await createOrganizationRow(tx, { id: orgId, name: parsed.data.name });
      const branchName = parsed.data.outletName ?? parsed.data.name;
      const branch = await createBranchRow(tx, {
        organizationId: orgId,
        name: branchName,
        ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
      });
      await createMembership(tx, { userId, organizationId: orgId, kind: "admin", isOwner: true });
      await seedDefaultSets(tx, orgId);
      await setUpNewOutlet(tx, orgId, { id: branch.id, name: branchName });
      await insertPublicPageSettings(tx, orgId);
      await tx.insert(onboardingProgress).values({ organizationId: orgId }).onConflictDoNothing();
      await audit(tx, {
        organizationId: orgId,
        actor: { type: "staff", id: userId },
        action: "organization.created",
        entity: { type: "organization", id: orgId },
        after: { name: parsed.data.name },
      });
      return { organizationId: orgId, branchId: branch.id };
    });
  },
  // Creates a new tenant rather than acting inside one, so there is no other tenant to cross into.
  { tenantScoped: false },
);

/* ---------- Onboarding state ---------- */

/**
 * Who may run onboarding is an open question (onboarding-ux.md section 7). The safe default is any Admin, because Admins
 * hold every permission anyway. Recorded as decision A33.
 */
function requireAdmin(ctx: TenantContext): void {
  if (ctx.kind !== "admin") throw AppError.forbidden("Only Admins can set up the restaurant.");
}

export type OnboardingState = {
  profile: OrganizationProfile;
  statuses: Record<string, StepStatus>;
  currentStep: StepId | null;
  steps: Array<{ id: StepId; title: string; why: string; requiredForGoLive: boolean; status: StepStatus | "todo" }>;
  minutesLeft: number;
  minutesLeftLabel: string;
  startedAt: string;
  completed: boolean;
  /** True when the person is coming back after leaving part-way, so the wizard can say "Welcome back". */
  welcomeBack: boolean;
};

async function loadProgress(tx: Tx, organizationId: string) {
  await tx.insert(onboardingProgress).values({ organizationId }).onConflictDoNothing();
  const [row] = await tx.select().from(onboardingProgress).where(eq(onboardingProgress.organizationId, organizationId)).limit(1);
  if (!row) throw new Error("Onboarding progress row is missing");
  return row;
}

/** A restaurant that already has a published dish has done the menu step, whatever the saved row says. */
async function withMenuDone(tx: Tx, statuses: Record<string, StepStatus>): Promise<Record<string, StepStatus>> {
  if (isStepComplete(statuses, "menu")) return statuses;
  return (await hasPublishedMenu(tx)) ? { ...statuses, menu: "done" } : statuses;
}

export const getOnboarding = defineService("onboarding.getOnboarding", async (ctx: TenantContext): Promise<OnboardingState> => {
  requireAdmin(ctx);
  return forTenant(ctx, async (tx) => {
    const [progress, profile] = await Promise.all([loadProgress(tx, ctx.orgId), getOrganizationProfile(tx, ctx.orgId)]);
    if (!profile) throw AppError.notFound("We could not find that restaurant.");
    const statuses = await withMenuDone(tx, progress.steps as Record<string, StepStatus>);
    const next = nextStep(statuses, profile);
    const steps = visibleSteps(profile).map((s) => ({
      id: s.id,
      title: s.title,
      why: s.why,
      requiredForGoLive: s.requiredForGoLive,
      status: (statuses[s.id] ?? "todo") as StepStatus | "todo",
    }));
    const left = minutesLeft(statuses, profile);
    const idleMs = Date.now() - progress.updatedAt.getTime();
    return {
      profile,
      statuses,
      currentStep: next,
      steps,
      minutesLeft: left,
      minutesLeftLabel: describeMinutesLeft(left),
      startedAt: progress.startedAt.toISOString(),
      completed: next === null,
      welcomeBack: Object.keys(statuses).length > 0 && idleMs > 10 * 60 * 1000,
    };
  });
});

/** Records that a step screen was shown (Tech_2.1.3). Only the first view of a step counts, so refreshing does not skew the funnel. */
export const recordStepViewed = defineService("onboarding.recordStepViewed", async (ctx: TenantContext, step: string): Promise<void> => {
  requireAdmin(ctx);
  if (!stepDefinition(step)) return;
  await forTenant(ctx, async (tx) => {
    const [seen] = await tx
      .select({ id: onboardingEvents.id })
      .from(onboardingEvents)
      .where(and(eq(onboardingEvents.step, step), eq(onboardingEvents.event, "viewed")))
      .limit(1);
    if (seen) return;
    await tx.insert(onboardingEvents).values({ organizationId: ctx.orgId, step, event: "viewed" });
  });
});

/**
 * Marks a step done or skipped and moves on (Tech_2.1.1). Required-for-go-live steps cannot be skipped, because the
 * checklist would stay incomplete. The step row is locked while it changes so two tabs cannot lose each other's progress.
 */
export const completeStep = defineService(
  "onboarding.completeStep",
  async (ctx: TenantContext, step: string, status: StepStatus): Promise<{ next: StepId | null }> => {
    requireAdmin(ctx);
    const def = stepDefinition(step);
    if (!def?.shipped) throw AppError.notFound("We could not find that step.");
    if (status === "skipped" && def.requiredForGoLive) throw AppError.validation(`${def.title} is needed before you can take orders.`);
    return forTenant(ctx, async (tx) => {
      await loadProgress(tx, ctx.orgId);
      const [row] = await tx
        .select()
        .from(onboardingProgress)
        .where(eq(onboardingProgress.organizationId, ctx.orgId))
        .for("update")
        .limit(1);
      if (!row) throw new Error("Onboarding progress row is missing");
      const profile = await getOrganizationProfile(tx, ctx.orgId);
      if (!profile) throw AppError.notFound("We could not find that restaurant.");
      if (step === "menu" && status === "done" && !(await hasPublishedMenu(tx))) {
        throw AppError.validation("Publish at least one menu item before you continue.");
      }
      const steps = { ...(await withMenuDone(tx, row.steps as Record<string, StepStatus>)), [step]: status };
      const next = nextStep(steps, profile);
      await tx
        .update(onboardingProgress)
        .set({ steps, currentStep: next ?? step, completedAt: next === null ? new Date() : null, updatedAt: new Date() })
        .where(eq(onboardingProgress.organizationId, ctx.orgId));
      await tx.insert(onboardingEvents).values({ organizationId: ctx.orgId, step, event: status === "done" ? "completed" : "skipped" });
      return { next };
    });
  },
);

/* ---------- Profile answers ---------- */

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter the restaurant name.").max(80).optional(),
  venueType: z.enum(VENUE_TYPE_VALUES).optional(),
  outletBand: z.enum(OUTLET_BAND_VALUES).optional(),
  menuSameness: z.enum(MENU_SAMENESS_VALUES).optional(),
  prepStyle: z.enum(PREP_STYLE_VALUES).optional(),
  serviceStyle: z.enum(SERVICE_STYLE_VALUES).optional(),
  teamSize: z.enum(TEAM_SIZE_VALUES).optional(),
  menuStart: z.enum(MENU_START_VALUES).optional(),
});
export type ProfileInput = z.infer<typeof profileSchema>;

/**
 * Saves answers to the onboarding questions. Choosing more than one outlet turns on the multi-outlet interface right away
 * (Tech_2.1.2); the data model is the same either way. Audited as a restaurant change.
 */
export const saveProfile = defineService("onboarding.saveProfile", async (ctx: TenantContext, raw: unknown): Promise<OrganizationProfile> => {
  requireAdmin(ctx);
  const parsed = profileSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fields[i.path.join(".") || "_"] ??= []).push(i.message);
    throw AppError.validation("Check the highlighted fields.", fields);
  }
  const patch: Partial<Omit<OrganizationProfile, "id">> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) (patch as Record<string, unknown>)[key] = value;
  }
  if (Object.keys(patch).length === 0) {
    return forTenant(ctx, async (tx) => {
      const current = await getOrganizationProfile(tx, ctx.orgId);
      if (!current) throw AppError.notFound("We could not find that restaurant.");
      return current;
    });
  }
  return forTenant(ctx, async (tx) => {
    const before = await getOrganizationProfile(tx, ctx.orgId);
    if (!before) throw AppError.notFound("We could not find that restaurant.");
    await updateOrganizationProfile(tx, ctx.orgId, patch);
    if (patch.outletBand && patch.outletBand !== "one" && before.outletMode === "single") {
      await setOutletMode(tx, ctx.orgId, "multi");
    }
    const changed = Object.keys(patch).filter((k) => (before as Record<string, unknown>)[k] !== (patch as Record<string, unknown>)[k]);
    if (changed.length > 0) {
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "organization.updated",
        entity: { type: "organization", id: ctx.orgId },
        before: Object.fromEntries(changed.map((k) => [k, (before as Record<string, unknown>)[k]])),
        after: Object.fromEntries(changed.map((k) => [k, (patch as Record<string, unknown>)[k]])),
        requestId: ctx.requestId ?? null,
      });
    }
    const after = await getOrganizationProfile(tx, ctx.orgId);
    if (!after) throw AppError.notFound("We could not find that restaurant.");
    return after;
  });
});

/** Funnel numbers for the platform console: how many restaurants viewed, finished or skipped each step (Tech_2.1.3). */
export async function funnelCounts(tx: Tx): Promise<Array<{ step: string; event: string; restaurants: number }>> {
  const rows = await tx
    .select({
      step: onboardingEvents.step,
      event: onboardingEvents.event,
      restaurants: sql<number>`count(distinct ${onboardingEvents.organizationId})::int`,
    })
    .from(onboardingEvents)
    .groupBy(onboardingEvents.step, onboardingEvents.event);
  return rows;
}
