import { defineService } from "@/lib/http/pipeline";
import { forTenant, type TenantContext } from "@/modules/access";
import { getChosenAiProvider } from "@/modules/platform";
import { effectiveProvider, isReadingEnabled, type VisionProvider } from "./vision";

/**
 * The provider menu reading uses right now: the Super Admin's choice on the platform console, read fresh on every call so a
 * switch there applies to the whole app at once, with no restart.
 */
export const currentVisionProvider = defineService(
  "menu.currentVisionProvider",
  async (ctx: TenantContext): Promise<VisionProvider> =>
    forTenant(ctx, async (tx) => effectiveProvider(await getChosenAiProvider(tx))).catch(
      (error) => {
        // The choice is stored in a table added by migration 0026. Until it is applied, menu reading keeps its default provider.
        if ((error as { cause?: { code?: string } }).cause?.code === "42P01")
          return effectiveProvider(null);
        throw error;
      },
    ),
);

/** Whether menu reading can run: the chosen provider has its key. */
export const readingEnabled = defineService(
  "menu.readingEnabled",
  async (ctx: TenantContext): Promise<boolean> =>
    isReadingEnabled(await currentVisionProvider(ctx)),
);
