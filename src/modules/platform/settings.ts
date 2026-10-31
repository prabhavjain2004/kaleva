import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { withPlatformRole } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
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
    const chosen = aiProviderSchema.parse(provider);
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
