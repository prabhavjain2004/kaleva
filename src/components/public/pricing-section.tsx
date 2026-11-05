import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatInr } from "@/lib/money";
import { durationLabel } from "@/modules/subscriptions/client";
import type { PublicProduct } from "@/modules/subscriptions";

/**
 * The public pricing page body: one card with the main subscription and its shortest-period price. Longer periods and add-ons
 * are bought after signing in, so the public page does not list them. The product and price come from the catalogue a Super
 * Admin edits, so this never disagrees with checkout. When there is nothing to show (the catalogue could not be read, or
 * nothing is on sale) it says so and points to the contact page.
 */
export function PricingSection({ products }: { products: PublicProduct[] }) {
  const core = products.filter((p) => p.kind === "core" && p.prices.length > 0);
  return (
    <section
      aria-label="Price"
      className="relative mx-auto -mt-12 flex max-w-xl flex-col gap-6 px-4 pb-10 sm:-mt-16"
    >
      {core.length > 0 ? (
        core.map((p) => {
          const price = p.prices[0]!;
          return (
            <article
              key={p.slug}
              aria-labelledby={`p-${p.slug}`}
              className="flex flex-col gap-6 rounded-3xl border-2 border-primary bg-surface p-6 shadow-overlay sm:p-10"
            >
              <div className="flex flex-col gap-3">
                <h2 id={`p-${p.slug}`} className="font-display text-3xl font-bold">
                  {p.name}
                </h2>
                {p.description ? <p className="text-lg text-text-muted">{p.description}</p> : null}
              </div>
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-display text-6xl leading-none font-bold tabular-nums text-primary sm:text-7xl">
                  {formatInr(price.pricePaise, { trimZeroDecimals: true })}
                </span>
                <span className="text-lg text-text-muted">
                  for {durationLabel(price.durationDays)}, per outlet
                </span>
              </p>
              <Button asChild size="lg" shape="pill" className="self-start">
                <Link href="/sign-up">Create your restaurant</Link>
              </Button>
            </article>
          );
        })
      ) : (
        <p className="rounded-3xl border border-border bg-surface p-8 text-lg text-text-muted shadow-overlay">
          Prices are not available right now. Please{" "}
          <Link href="/contact" className="underline underline-offset-4">
            contact us
          </Link>{" "}
          and we will send them to you.
        </p>
      )}
    </section>
  );
}
