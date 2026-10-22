export type SubscriptionStatus =
  | "trial"
  | "active"
  | "past_due"
  | "grace"
  | "suspended"
  | "cancelled"
  | "expired";

export type BillingCycle = "monthly" | "annual";

export type PlanPriceView = {
  billingCycle: BillingCycle;
  pricePaise: number;
  currency: string;
};

export type PlanView = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  active: boolean;
  maxOutlets: number;
  maxStaff: number;
  maxMonthlyOrders: number;
  features: string[];
  prices: PlanPriceView[];
};

export type SubscriptionView = {
  id: string;
  organizationId: string;
  planId: string;
  planName: string;
  planSlug: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  trialEndsAt: Date | null;
  cancelAtPeriodEnd: boolean;
  limits: {
    maxOutlets: number;
    maxStaff: number;
    maxMonthlyOrders: number;
  };
  features: string[];
};

export type UsageMeter = {
  metric: "outlets" | "staff" | "monthly_orders";
  label: string;
  current: number;
  max: number;
  unit: string;
  percentage: number;
  isNearLimit: boolean;
  isLimitReached: boolean;
};

export type FeatureFlagView = {
  key: string;
  description: string | null;
  defaultBool: boolean;
  effectiveValue: boolean;
  hasOverride: boolean;
};

export type TenantDataExport = {
  exportedAt: string;
  version: string;
  organization: {
    id: string;
    name: string;
    outletMode: string;
    status: string;
    legalName: string | null;
    gstin: string | null;
    createdAt: string;
  };
  outlets: Array<{
    id: string;
    name: string;
    timezone: string;
    businessDayCutoff: string;
    status: string;
  }>;
  stations: Array<{ id: string; name: string; branchId: string }>;
  areas: Array<{ id: string; name: string; branchId: string }>;
  tables: Array<{ id: string; label: string; branchId: string; seats: number }>;
  categories: Array<{ id: string; name: string; status: string }>;
  items: Array<{ id: string; name: string; categoryId: string; dietaryMark: string; status: string }>;
  billsCount: number;
  ordersCount: number;
};
