import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { platformSettings } from "@/modules/platform/schema";
import { entitlementOverrides } from "./schema";

/**
 * Feature flags (Tech_8.1.2). The list of flags and their built-in defaults is in code: a flag only exists when the code that reads
 * it does. A Super Admin can change a flag's default for everyone with a platform setting named `flag.<key>` (value `on` or `off`),
 * and switch a flag for one restaurant with an override of kind `flag`. The restaurant's override wins over the default, and the
 * default setting wins over the one in code.
 */
export const DEFAULT_FLAGS: ReadonlyArray<{ key: string; description: string; defaultBool: boolean }> = [
  { key: "customer_phone_verification", description: "Customer OTP challenge at checkout", defaultBool: false },
  { key: "kitchen_station_routing", description: "Multi-counter item ticket split routing", defaultBool: true },
  { key: "online_payments_upi", description: "Direct UPI & Card payments on customer mobile checkout", defaultBool: false },
  { key: "inventory_auto_deduct", description: "Automatic stock deduction upon order confirmation", defaultBool: false },
];

const SETTING_PREFIX = "flag.";

export function isKnownFlag(flagKey: string): boolean {
  return DEFAULT_FLAGS.some((f) => f.key === flagKey);
}

/** The default of every flag, with any platform setting applied. Anything other than `on` in a setting means off (fail closed). */
export async function loadFlagDefaults(tx: Tx): Promise<Map<string, boolean>> {
  const rows = await tx
    .select({ key: platformSettings.key, value: platformSettings.value })
    .from(platformSettings)
    .where(inArray(platformSettings.key, DEFAULT_FLAGS.map((f) => SETTING_PREFIX + f.key)));
  const fromSettings = new Map(rows.map((r) => [r.key.slice(SETTING_PREFIX.length), r.value === "on"]));
  return new Map(DEFAULT_FLAGS.map((f) => [f.key, fromSettings.get(f.key) ?? f.defaultBool]));
}

/**
 * Whether a feature flag is on for a restaurant, inside a transaction that can already see that
 * restaurant's rows. A restaurant-specific override wins over the flag's default (Tech_8.1.2).
 * A flag that is not in the list is off.
 */
export async function isFlagEnabled(tx: Tx, organizationId: string, flagKey: string): Promise<boolean> {
  if (!isKnownFlag(flagKey)) return false;
  const [override] = await tx
    .select({ enabled: entitlementOverrides.enabled })
    .from(entitlementOverrides)
    .where(
      and(
        eq(entitlementOverrides.organizationId, organizationId),
        eq(entitlementOverrides.kind, "flag"),
        eq(entitlementOverrides.featureKey, flagKey),
      ),
    )
    .limit(1);
  if (override) return override.enabled;
  return (await loadFlagDefaults(tx)).get(flagKey) ?? false;
}
