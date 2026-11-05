import Link from "next/link";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatInr } from "@/lib/money";
import { durationLabel } from "@/modules/subscriptions/client";
import type { PublicProduct } from "@/modules/subscriptions";

const INCLUDED = [
  "Guests scan the table code and order from their phones",
  "A ticket for each kitchen counter the moment an order lands",
  "One bill per table, settled in cash or by card",
  "Daily closing and reports that match the bills",
  "Unlimited staff, orders, tables and menu items",
  "Every sensitive change recorded with who made it",
] as const;

const FACTS = [
  {
    title: "Priced per outlet",
    body: "Each outlet is paid for on its own, for the days you choose. Add an outlet when you grow.",
  },
  {
    title: "Nothing renews by itself",
    body: "We never charge you again on our own. When your days run out, you choose whether to buy another period.",
  },
  {
    title: "The price is the price",
    body: "The amount shown is the amount charged, in Indian rupees. No setup fee and no limits to unlock.",
  },
] as const;

/** A price list set like a printed menu: the days on the left, a dotted line, the price on the right. */
function PriceList({ product, className }: { product: PublicProduct; className?: string }) {
  return (
    <ul aria-label={`${product.name} prices`} className={cn("flex flex-col", className)}>
      {product.prices.map((price) => (
        <li key={price.durationDays} className="flex items-baseline gap-3 py-2.5">
          <span className="text-lg">{durationLabel(price.durationDays)}</span>
          <span
            aria-hidden="true"
            className="h-0 min-w-6 flex-1 self-end border-b-2 border-dotted border-border-strong pb-1.5"
          />
          <span className="font-display text-2xl font-bold tabular-nums">
            {formatInr(price.pricePaise, { trimZeroDecimals: true })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function CoreCard({ product }: { product: PublicProduct }) {
  const first = product.prices[0];
  return (
    <article
      aria-labelledby={`p-${product.slug}`}
      className="flex flex-col gap-8 rounded-3xl border-2 border-primary bg-surface p-6 shadow-overlay sm:p-10"
    >
      <div className="flex flex-col gap-3">
        <Badge tone="primary" className="self-start">
          Every outlet starts here
        </Badge>
        <h2 id={`p-${product.slug}`} className="font-display text-4xl font-bold">
          {product.name}
        </h2>
        {product.description ? (
          <p className="max-w-prose text-lg text-text-muted">{product.description}</p>
        ) : null}
      </div>

      {first ? (
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="font-display text-6xl leading-none font-bold tabular-nums text-primary sm:text-7xl">
            {formatInr(first.pricePaise, { trimZeroDecimals: true })}
          </span>
          <span className="text-lg text-text-muted">
            for {durationLabel(first.durationDays)}, per outlet
          </span>
        </p>
      ) : null}

      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-semibold">Pay for as long as you like</h3>
        <PriceList product={product} className="divide-y divide-border" />
      </div>

      <Button asChild size="lg" shape="pill" className="self-start">
        <Link href="/sign-up">Create your restaurant</Link>
      </Button>

      <div className="flex flex-col gap-4 border-t border-border pt-8">
        <h3 className="text-lg font-semibold">What you get</h3>
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {INCLUDED.map((item) => (
            <li key={item} className="flex gap-3">
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                <Check className="size-4" aria-hidden="true" />
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function AddonCard({ product }: { product: PublicProduct }) {
  return (
    <article
      aria-labelledby={`p-${product.slug}`}
      className="flex flex-col gap-6 rounded-3xl border border-border bg-surface-sunken p-6 sm:p-8"
    >
      <div className="flex flex-col gap-3">
        <Badge className="self-start">Optional, needs the main subscription</Badge>
        <h2 id={`p-${product.slug}`} className="font-display text-3xl font-bold">
          {product.name}
        </h2>
        {product.description ? <p className="text-text-muted">{product.description}</p> : null}
      </div>
      <PriceList product={product} className="divide-y divide-border" />
    </article>
  );
}

/**
 * The public pricing page body. The products and prices come from the catalogue a Super Admin edits, so this never disagrees
 * with checkout. The main subscription is the featured card; optional add-ons sit beside it, quieter. When there is nothing to
 * show (the catalogue could not be read, or nothing is on sale) it says so and points to the contact page.
 */
export function PricingSection({ products }: { products: PublicProduct[] }) {
  const core = products.filter((p) => p.kind === "core");
  const addons = products.filter((p) => p.kind === "addon");
  return (
    <section
      aria-label="Plans and prices"
      className="relative mx-auto -mt-12 max-w-6xl px-4 pb-6 sm:-mt-16"
    >
      {products.length > 0 ? (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
          <div className="flex flex-col gap-6">
            {core.map((p) => (
              <CoreCard key={p.slug} product={p} />
            ))}
          </div>
          <div className="flex flex-col gap-8">
            {addons.map((p) => (
              <AddonCard key={p.slug} product={p} />
            ))}
            <div className="flex flex-col gap-4 px-1">
              <dl className="flex flex-col divide-y divide-border">
                {FACTS.map((f) => (
                  <div key={f.title} className="flex flex-col gap-1 py-4 first:pt-0">
                    <dt className="text-lg font-semibold">{f.title}</dt>
                    <dd className="text-text-muted">{f.body}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-text-muted">
                Read the{" "}
                <Link href="/refunds" className="underline underline-offset-4">
                  refund and cancellation policy
                </Link>
                , or{" "}
                <Link href="/contact" className="underline underline-offset-4">
                  contact us
                </Link>{" "}
                with any question.
              </p>
            </div>
          </div>
        </div>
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
