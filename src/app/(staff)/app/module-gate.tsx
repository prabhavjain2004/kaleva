import { Lock } from "lucide-react";
import { EmptyState } from "@/components/shared/state-panels";
import { isAppError } from "@/lib/errors";
import type { TenantContext } from "@/modules/access";
import { requireEntitlement } from "@/modules/subscriptions";

/**
 * Whether the restaurant's plan lacks a module. A page for a module the plan does not include shows
 * this notice instead of a broken screen (UX_8.2.2). The services refuse too: hiding is never enforcement.
 */
export async function planLacks(ctx: TenantContext, feature: string): Promise<boolean> {
  try {
    await requireEntitlement(ctx, feature);
    return false;
  } catch (error) {
    if (isAppError(error) && error.code === "rule_violation") return true;
    throw error;
  }
}

export function UpgradeNotice({ what }: { what: string }) {
  return (
    <EmptyState
      icon={Lock}
      title={`${what} is not part of your plan`}
      body="Choose a bigger plan under Settings, Plan and subscription, and it appears here."
    />
  );
}
