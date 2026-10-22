import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

/**
 * Tax rates with effective dates (Tech_2.6.1). A rate change is a new row with a later `valid_from`, so past
 * bills never change. Rates are integer basis points (500 = 5%). Unreviewed: tax handling must be confirmed
 * by a chartered accountant before billing launches (HLD_6.1.3).
 */
export const taxRates = pgTable(
  "tax_rates",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    rateBp: integer("rate_bp").notNull(),
    validFrom: date("valid_from", { mode: "string" }).notNull(),
    ...timestamps(),
  },
  (t) => [
    index("tax_rates_org_idx").on(t.organizationId, t.name, t.validFrom),
    check("tax_rates_rate_chk", sql`${t.rateBp} between 0 and 10000`),
    ...tenantPolicies("tax_rates"),
    ...platformReadPolicies("tax_rates"),
  ],
);

/** Service charge per outlet (Tech_2.6.3). Off by default. Its tax treatment is unreviewed (HLD_2.6.2). */
export const serviceChargeSettings = pgTable(
  "service_charge_settings",
  {
    branchId: uuid("branch_id").primaryKey(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    rateBp: integer("rate_bp").notNull().default(0),
    taxable: boolean("taxable").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "service_charge_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("service_charge_org_idx").on(t.organizationId),
    check("service_charge_rate_chk", sql`${t.rateBp} between 0 and 3000`),
    ...tenantPolicies("service_charge_settings"),
    ...platformReadPolicies("service_charge_settings"),
  ],
);
