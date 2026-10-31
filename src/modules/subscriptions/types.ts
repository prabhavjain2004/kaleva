/** Kept for the one-row summary (`subscriptions`) the Super Admin lists and counts read. Access itself comes from `access.ts`. */
export type SubscriptionStatus =
  | "trial"
  | "active"
  | "past_due"
  | "grace"
  | "suspended"
  | "cancelled"
  | "expired";

export type BillingCycle = "monthly" | "annual";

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
