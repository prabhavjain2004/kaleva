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

const ADDON_BODY: Record<string, string> = {
  inventory: "Inventory is an add-on. The owner can switch it on under Settings, Plan and subscription, and it appears here.",
  crm: "CRM is an add-on that is not on sale yet. It appears here once it is switched on for your restaurant.",
};

export function UpgradeNotice({ what, addon = "inventory" }: { what: string; addon?: "inventory" | "crm" }) {
  return <EmptyState icon={Lock} title={`${what} is not part of your plan`} body={ADDON_BODY[addon] ?? ADDON_BODY.inventory!} />;
}
