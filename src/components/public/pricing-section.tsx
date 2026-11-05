import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatInr } from "@/lib/money";
import { durationLabel } from "@/modules/subscriptions/client";
import type { PublicProduct } from "@/modules/subscriptions";

function ProductCard({ product }: { product: PublicProduct }) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-col gap-1">
        <h3 className="text-xl font-semibold">{product.name}</h3>
        {product.kind === "addon" ? (
          <p className="text-sm text-text-muted">Optional extra, needs the main subscription.</p>
        ) : null}
        {product.description ? <p className="text-text-muted">{product.description}</p> : null}
      </div>
      <ul className="flex flex-col gap-2">
        {product.prices.map((price) => (
          <li
            key={price.durationDays}
            className="flex items-baseline justify-between gap-3 rounded-xl bg-surface-sunken px-3 py-2"
          >
            <span className="text-text-muted">{durationLabel(price.durationDays)}</span>
            <span className="font-mono text-lg font-semibold">
              {formatInr(price.pricePaise, { trimZeroDecimals: true })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The public pricing section. The products and prices come from the catalogue a Super Admin edits, so this never disagrees with
 * checkout. When there is nothing to show (the catalogue could not be read, or nothing is on sale) it says so and points to the
 * contact page instead of showing a wrong or empty table.
 */
export function PricingSection({
  products,
  headingLevel = 2,
}: {
  products: PublicProduct[];
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section
      id="pricing"
      aria-labelledby="pricing-h"
      className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-14"
    >
      <div className="flex flex-col gap-2">
        <Heading id="pricing-h" className="font-display text-3xl font-bold">
          Simple pricing, per outlet
        </Heading>
        <p className="max-w-prose text-lg text-text-muted">
          Pay for each outlet for the days you choose. There is no limit on staff, orders, tables or
          menu items. The price shown is the amount charged, in Indian rupees.
        </p>
      </div>
      {products.length > 0 ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <ProductCard key={p.slug} product={p} />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-border bg-surface p-5 text-text-muted">
          Prices are not available right now. Please{" "}
          <Link href="/contact" className="underline underline-offset-4">
            contact us
          </Link>{" "}
          and we will send them to you.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild size="lg" shape="pill">
          <Link href="/sign-up">Create your restaurant</Link>
        </Button>
        <Link href="/refunds" className="inline-flex min-h-11 items-center underline underline-offset-4">
          Refund and cancellation policy
        </Link>
      </div>
    </section>
  );
}
