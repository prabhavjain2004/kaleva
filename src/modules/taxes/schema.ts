import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text } from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { platformReadPolicies, tenantPolicies } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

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

