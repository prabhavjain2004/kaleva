export type { SubscriptionStatus, BillingCycle, FeatureFlagView } from "./types";

/** Words and tones for the summary status the Super Admin console shows for a restaurant. */
export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  trial: "Free trial",
  active: "Active",
  past_due: "Payment overdue",
  grace: "Payment due",
  suspended: "Suspended",
  cancelled: "Cancelled",
  expired: "Restricted",
};

export const SUBSCRIPTION_STATUS_TONES: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  trial: "neutral",
  active: "success",
  past_due: "warning",
  grace: "warning",
  suspended: "danger",
  cancelled: "neutral",
  expired: "danger",
};

/** The state of one product at one outlet, in words an owner reads (UX_0.1.4). */
export const ACCESS_STATE_LABELS: Record<string, string> = {
  trial: "Free trial",
  active: "Active",
  grace: "Payment due",
  expired: "Expired",
};

export const ACCESS_STATE_TONES: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  trial: "neutral",
  active: "success",
  grace: "warning",
  expired: "danger",
};

/** "30 days", "3 months" would hide the exact 30-day rule, so durations are always shown in days. */
export function durationLabel(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}
