import { asc, eq } from "drizzle-orm";
import { withScope } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { planPrices, plans } from "./schema";

/** One thing Kaleva sells, as a visitor to the public site sees it. */
export type PublicProduct = {
  slug: string;
  name: string;
  description: string | null;
  kind: "core" | "addon";
  prices: { durationDays: number; pricePaise: number }[];
};

/**
 * What the public pricing section shows: the products a Super Admin has switched on and made sellable, with their active
 * prices. It reads the same tables checkout reads, so the page can never disagree with what is charged. The catalogue holds
 * no restaurant data, and the transaction is read-only. A product with no active price is left out.
 */
export const listPublicPricing = defineService(
  "subscriptions.listPublicPricing",
  async (): Promise<PublicProduct[]> =>
    withScope({ readOnly: true }, async (tx) => {
      const products = await tx
        .select()
        .from(plans)
        .where(eq(plans.active, true))
        .orderBy(asc(plans.sortOrder), asc(plans.name));
      const prices = await tx
        .select()
        .from(planPrices)
        .where(eq(planPrices.active, true))
        .orderBy(asc(planPrices.durationDays));
      return products
        .filter((p) => p.sellable)
        .map((p) => ({
          slug: p.slug,
          name: p.name,
          description: p.description,
          kind: p.kind === "addon" ? ("addon" as const) : ("core" as const),
          prices: prices
            .filter((r) => r.planId === p.id)
            .map((r) => ({ durationDays: r.durationDays, pricePaise: r.pricePaise })),
        }))
        .filter((p) => p.prices.length > 0);
    }),
  { tenantScoped: false },
);
