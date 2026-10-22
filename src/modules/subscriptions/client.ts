export type {
  SubscriptionStatus,
  BillingCycle,
  PlanPriceView,
  PlanView,
  SubscriptionView,
  UsageMeter,
  FeatureFlagView,
  TenantDataExport,
} from "./types";

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  trial: "Free Trial",
  active: "Active",
  past_due: "Payment Past Due",
  grace: "Grace Period",
  suspended: "Suspended",
  cancelled: "Cancelled",
  expired: "Expired",
};

export const SUBSCRIPTION_STATUS_TONES: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  trial: "neutral",
  active: "success",
  past_due: "warning",
  grace: "warning",
  suspended: "danger",
  cancelled: "neutral",
  expired: "neutral",
};
