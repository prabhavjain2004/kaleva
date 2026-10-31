import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { withPlatformRole } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { parseInput } from "./validate";
import { AppError } from "@/lib/errors";
import { platformSettings } from "./schema";

/** The AI providers the app can read menu pictures with. Add a provider here, then in menu-extract. */
export const AI_PROVIDERS = ["openrouter", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_PROVIDER_LABEL: Record<AiProvider, string> = {
  openrouter: "OpenRouter",
  gemini: "Google Gemini",
};

const AI_PROVIDER_KEY = "ai.provider";

function asProvider(value: string | undefined): AiProvider | null {
  return AI_PROVIDERS.find((p) => p === value) ?? null;
}

/**
 * The provider a Super Admin chose, or null when none was chosen yet. Read inside any transaction, so the runtime and the
 * console both use it. An unknown stored value counts as not chosen, so a bad row never breaks reading menus.
 */
export async function getChosenAiProvider(tx: Tx): Promise<AiProvider | null> {
  const [row] = await tx
    .select({ value: platformSettings.value })
    .from(platformSettings)
    .where(eq(platformSettings.key, AI_PROVIDER_KEY))
    .limit(1);
  return asProvider(row?.value);
}

export const aiProviderSchema = z.enum(AI_PROVIDERS);

/** Switches the AI provider for the whole app. Takes effect on the next request, with no restart. */
export const setAiProvider = defineService(
  "platform.setAiProvider",
  async (adminId: string, provider: AiProvider): Promise<void> => {
    const chosen = parseInput(aiProviderSchema, provider, "Choose one of the listed providers.");
    await withPlatformRole({}, async (tx) => {
      const before = await getChosenAiProvider(tx);
      await tx
        .insert(platformSettings)
        .values({ key: AI_PROVIDER_KEY, value: chosen, updatedBy: adminId })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { value: chosen, updatedBy: adminId, updatedAt: new Date() },
        });
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "system_config.updated",
        entity: { type: "system_config", id: AI_PROVIDER_KEY },
        before: { provider: before },
        after: { provider: chosen },
      });
    });
  },
  { tenantScoped: false },
);

/** What the System config page shows: the choice and when it last changed. */
export const readSystemConfig = defineService(
  "platform.readSystemConfig",
  async (): Promise<{ aiProvider: AiProvider | null; changedAt: Date | null }> =>
    withPlatformRole({}, async (tx) => {
      const [row] = await tx
        .select({ value: platformSettings.value, updatedAt: platformSettings.updatedAt })
        .from(platformSettings)
        .where(eq(platformSettings.key, AI_PROVIDER_KEY))
        .limit(1);
      return { aiProvider: asProvider(row?.value), changedAt: row?.updatedAt ?? null };
    }),
  { tenantScoped: false },
);

const ANNOUNCEMENT_KEY = "announcement";

export const announcementSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(300, "Keep the message under 300 characters."),
  tone: z.enum(["info", "warning"]),
});
export type AnnouncementSetting = z.infer<typeof announcementSchema>;

const NO_ANNOUNCEMENT: AnnouncementSetting = { enabled: false, message: "", tone: "info" };

/** A stored value that does not parse counts as no announcement, so a bad row never breaks the staff app. */
function parseAnnouncement(value: string | undefined): AnnouncementSetting {
  if (!value) return NO_ANNOUNCEMENT;
  try {
    const parsed = announcementSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : NO_ANNOUNCEMENT;
  } catch {
    return NO_ANNOUNCEMENT;
  }
}

/** The message to show at the top of every restaurant's staff app right now, or null when there is none. */
export async function getLiveAnnouncement(
  tx: Tx,
): Promise<{ message: string; tone: "info" | "warning" } | null> {
  const [row] = await tx
    .select({ value: platformSettings.value })
    .from(platformSettings)
    .where(eq(platformSettings.key, ANNOUNCEMENT_KEY))
    .limit(1);
  const a = parseAnnouncement(row?.value);
  return a.enabled && a.message ? { message: a.message, tone: a.tone } : null;
}

/** The announcement as the console edits it, switched on or off, with when it last changed. */
export const readAnnouncement = defineService(
  "platform.readAnnouncement",
  async (): Promise<AnnouncementSetting & { changedAt: Date | null }> =>
    withPlatformRole({}, async (tx) => {
      const [row] = await tx
        .select({ value: platformSettings.value, updatedAt: platformSettings.updatedAt })
        .from(platformSettings)
        .where(eq(platformSettings.key, ANNOUNCEMENT_KEY))
        .limit(1);
      return { ...parseAnnouncement(row?.value), changedAt: row?.updatedAt ?? null };
    }),
  { tenantScoped: false },
);

/** Shows or hides a message at the top of every restaurant's staff app. Takes effect on the next page load. */
export const setAnnouncement = defineService(
  "platform.setAnnouncement",
  async (adminId: string, raw: unknown): Promise<void> => {
    const parsed = announcementSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppError.validation("Check the message and try again.", {
        message: parsed.error.issues.map((i) => i.message),
      });
    }
    const next = parsed.data;
    if (next.enabled && !next.message)
      throw AppError.validation("Write the message to show.", {
        message: ["Write the message to show."],
      });
    await withPlatformRole({}, async (tx) => {
      const [row] = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, ANNOUNCEMENT_KEY))
        .limit(1);
      const value = JSON.stringify(next);
      await tx
        .insert(platformSettings)
        .values({ key: ANNOUNCEMENT_KEY, value, updatedBy: adminId })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { value, updatedBy: adminId, updatedAt: new Date() },
        });
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "system_config.updated",
        entity: { type: "system_config", id: ANNOUNCEMENT_KEY },
        before: parseAnnouncement(row?.value),
        after: next,
      });
    });
  },
  { tenantScoped: false },
);

/**
 * The announcement for the signed-in restaurant staff member's screen. Read on every page load, so a Super Admin's change
 * shows at once. Until migration 0026 is applied there is no settings table, and there is simply no announcement.
 */
export const currentAnnouncement = defineService(
  "platform.currentAnnouncement",
  async (ctx: TenantContext): Promise<{ message: string; tone: "info" | "warning" } | null> =>
    forTenant(ctx, (tx) => getLiveAnnouncement(tx)).catch((error) => {
      if ((error as { cause?: { code?: string } }).cause?.code === "42P01") return null;
      throw error;
    }),
);
