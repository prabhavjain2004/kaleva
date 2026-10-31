import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { withPlatformRole } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { platformSettings } from "@/modules/platform/schema";

/**
 * Billing settings a Super Admin controls (PRD sections 4, 6, 7, 12). They live in `platform_settings`, one row per key,
 * so changing one takes effect on the next request with no deploy. A key with no row uses the default below, which is
 * the starting value shown to the Super Admin, not a rule baked into the app.
 */
export type BillingConfig = {
  /** Length of the free trial for a new restaurant, in days. 0 means no trial. */
  trialDays: number;
  /** Product slugs a trial includes besides the core subscription. */
  trialAddons: string[];
  /** How long after a paid period ends the core product keeps working while payment is awaited, in hours. */
  graceHours: number;
  /** Reminders sent this many days before a paid period ends. */
  reminderDays: number[];
  /** The last warning goes out this many hours before the payment window closes. */
  finalWarningHours: number;
  /** GST rate extracted from subscription charges, in basis points. */
  gstRateBp: number;
  /** An add-on bought part-way through is charged only until the core subscription ends. */
  addonAlignWithCore: boolean;
};

export const BILLING_DEFAULTS: BillingConfig = {
  trialDays: 14,
  trialAddons: ["inventory"],
  graceHours: 24,
  reminderDays: [7, 3],
  finalWarningHours: 6,
  gstRateBp: 1800,
  addonAlignWithCore: true,
};

const KEYS = {
  trialDays: "billing.trial_days",
  trialAddons: "billing.trial_addons",
  graceHours: "billing.grace_hours",
  reminderDays: "billing.reminder_days",
  finalWarningHours: "billing.final_warning_hours",
  gstRateBp: "billing.gst_rate_bp",
  addonAlignWithCore: "billing.addon_align_with_core",
} as const;

const slugList = z
  .array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,40}$/, "Use letters, numbers and dashes."))
  .max(10);

export const billingConfigSchema = z.object({
  trialDays: z.coerce.number().int().min(0, "Cannot be negative.").max(365, "At most 365 days."),
  trialAddons: slugList,
  graceHours: z.coerce.number().int().min(0).max(720, "At most 720 hours (30 days)."),
  reminderDays: z.array(z.coerce.number().int().min(1).max(60)).max(6),
  finalWarningHours: z.coerce.number().int().min(0).max(720),
  gstRateBp: z.coerce.number().int().min(0).max(5000, "At most 50%."),
  addonAlignWithCore: z.boolean(),
});

const reasonSchema = z.string().trim().min(10, "Write a reason of at least 10 characters.").max(500);

export function serializeConfig(config: BillingConfig): Record<string, string> {
  return {
    [KEYS.trialDays]: String(config.trialDays),
    [KEYS.trialAddons]: config.trialAddons.join(","),
    [KEYS.graceHours]: String(config.graceHours),
    [KEYS.reminderDays]: config.reminderDays.join(","),
    [KEYS.finalWarningHours]: String(config.finalWarningHours),
    [KEYS.gstRateBp]: String(config.gstRateBp),
    [KEYS.addonAlignWithCore]: config.addonAlignWithCore ? "true" : "false",
  };
}

function intOr(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

function listOf(value: string | undefined): string[] | null {
  if (value === undefined) return null;
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

/** Builds the settings from stored rows. A missing or unreadable value falls back to the default, so a bad row never breaks billing. */
export function parseBillingConfig(rows: { key: string; value: string }[]): BillingConfig {
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const reminder = listOf(m.get(KEYS.reminderDays));
  const parsedReminder = reminder?.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 60);
  return {
    trialDays: intOr(m.get(KEYS.trialDays), BILLING_DEFAULTS.trialDays, 0, 365),
    trialAddons: listOf(m.get(KEYS.trialAddons)) ?? BILLING_DEFAULTS.trialAddons,
    graceHours: intOr(m.get(KEYS.graceHours), BILLING_DEFAULTS.graceHours, 0, 720),
    reminderDays: parsedReminder
      ? [...new Set(parsedReminder)].sort((a, b) => b - a)
      : BILLING_DEFAULTS.reminderDays,
    finalWarningHours: intOr(m.get(KEYS.finalWarningHours), BILLING_DEFAULTS.finalWarningHours, 0, 720),
    gstRateBp: intOr(m.get(KEYS.gstRateBp), BILLING_DEFAULTS.gstRateBp, 0, 5000),
    addonAlignWithCore: m.get(KEYS.addonAlignWithCore)
      ? m.get(KEYS.addonAlignWithCore) === "true"
      : BILLING_DEFAULTS.addonAlignWithCore,
  };
}

/** The billing settings, read inside any transaction (the runtime role may read `platform_settings`). */
export async function readBillingConfig(tx: Tx): Promise<BillingConfig> {
  const rows = await tx
    .select({ key: platformSettings.key, value: platformSettings.value })
    .from(platformSettings)
    .where(inArray(platformSettings.key, Object.values(KEYS)));
  return parseBillingConfig(rows);
}

/** What the Super Admin page shows: the settings plus when and whether each was changed from its default. */
export const readBillingSettings = defineService(
  "platform.readBillingSettings",
  async (): Promise<{ config: BillingConfig; changedAt: Date | null }> =>
    withPlatformRole({}, async (tx) => {
      const rows = await tx
        .select({ key: platformSettings.key, value: platformSettings.value, updatedAt: platformSettings.updatedAt })
        .from(platformSettings)
        .where(inArray(platformSettings.key, Object.values(KEYS)));
      const changedAt = rows.reduce<Date | null>((latest, r) => (!latest || r.updatedAt > latest ? r.updatedAt : latest), null);
      return { config: parseBillingConfig(rows), changedAt };
    }),
  { tenantScoped: false },
);

/** Saves the billing settings. Needs a written reason and is audited with the values before and after. */
export const saveBillingConfig = defineService(
  "platform.saveBillingConfig",
  async (adminId: string, raw: unknown, reasonRaw: unknown): Promise<BillingConfig> => {
    const parsed = billingConfigSchema.safeParse(raw);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) (fields[issue.path.join(".") || "_"] ??= []).push(issue.message);
      throw AppError.validation("Check the highlighted fields and try again.", fields);
    }
    const reason = reasonSchema.safeParse(reasonRaw);
    if (!reason.success) throw AppError.validation(reason.error.issues[0]?.message ?? "Write a reason.", { reason: ["Write a reason of at least 10 characters."] });
    const next: BillingConfig = {
      ...parsed.data,
      trialAddons: [...new Set(parsed.data.trialAddons)],
      reminderDays: [...new Set(parsed.data.reminderDays)].sort((a, b) => b - a),
    };
    return withPlatformRole({}, async (tx) => {
      const beforeRows = await tx
        .select({ key: platformSettings.key, value: platformSettings.value })
        .from(platformSettings)
        .where(inArray(platformSettings.key, Object.values(KEYS)));
      const before = parseBillingConfig(beforeRows);
      for (const [key, value] of Object.entries(serializeConfig(next))) {
        await tx
          .insert(platformSettings)
          .values({ key, value, updatedBy: adminId })
          .onConflictDoUpdate({
            target: platformSettings.key,
            set: { value, updatedBy: adminId, updatedAt: new Date() },
          });
      }
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "billing_config.updated",
        entity: { type: "billing_config", id: "billing" },
        reason: reason.data,
        before,
        after: next,
      });
      return next;
    });
  },
  { tenantScoped: false },
);

