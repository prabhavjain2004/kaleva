import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAtOnly, id, organizationId, timestamps } from "../../lib/db/columns";
import { platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Onboarding state (Tech_2.1.1). Each step is saved as the person moves on, so closing the tab and coming back
 * resumes at the same step. Step statuses are `done`, `skipped` or absent (not reached).
 */
export const onboardingProgress = pgTable(
  "onboarding_progress",
  {
    organizationId: uuid("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    steps: jsonb("steps").$type<Record<string, "done" | "skipped">>().notNull().default({}),
    currentStep: text("current_step").notNull().default("about"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps(),
  },
  () => [...tenantPoliciesFor("onboarding_progress"), ...platformReadPolicies("onboarding_progress")],
);

function tenantPoliciesFor(table: string) {
  return tenantPolicies(table);
}

/** Funnel events (Tech_2.1.3): what the PRD's success metrics are computed from, with no third-party analytics tool. */
export const onboardingEvents = pgTable(
  "onboarding_events",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    step: text("step").notNull(),
    /** viewed | completed | skipped | abandoned */
    event: text("event").notNull(),
    ...createdAtOnly(),
  },
  (t) => [
    index("onboarding_events_org_idx").on(t.organizationId, t.createdAt),
    ...tenantPolicies("onboarding_events"),
    ...platformReadPolicies("onboarding_events"),
  ],
);
