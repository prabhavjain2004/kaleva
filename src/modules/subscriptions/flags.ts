import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { featureFlagOverrides, featureFlags } from "./schema";

/**
 * Whether a feature flag is on for a restaurant, inside a transaction that can already see that
 * restaurant's rows. A restaurant-specific override wins over the flag's default (Tech_8.1.2).
 */
export async function isFlagEnabled(tx: Tx, organizationId: string, flagKey: string): Promise<boolean> {
  const [override] = await tx
    .select({ enabled: featureFlagOverrides.enabled })
    .from(featureFlagOverrides)
    .where(
      and(
        eq(featureFlagOverrides.organizationId, organizationId),
        eq(featureFlagOverrides.flagKey, flagKey),
      ),
    )
    .limit(1);
  if (override) return override.enabled;
  const [flag] = await tx
    .select({ defaultBool: featureFlags.defaultBool })
    .from(featureFlags)
    .where(eq(featureFlags.key, flagKey))
    .limit(1);
  return flag?.defaultBool ?? false;
}
