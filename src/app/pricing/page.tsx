import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";
import { PublicHero } from "@/components/shared/public-hero";
import { PricingSection } from "@/components/public/pricing-section";
import { SiteFooter } from "@/components/public/site-footer";
import { listPublicPricing } from "@/modules/subscriptions";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "What Kaleva costs for each outlet, in Indian rupees. No limit on staff, orders, tables or menu items.",
};

// Read on request: the prices come from the database and a Super Admin can change them at any time.
export const dynamic = "force-dynamic";

export default async function PricingPage() {
  // A catalogue that cannot be read shows the "not available" message, never an error page.
  const products = await listPublicPricing().catch(() => []);
  return (
    <>
      <PublicHero overlap className="pb-20 sm:pb-24">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 sm:gap-14">
          <div className="flex items-center justify-between gap-3">
            <Link href="/" aria-label="Kaleva home" className="rounded-full">
              <Logo onAccent />
            </Link>
            <Button
              asChild
              shape="pill"
              className="bg-restaurant-on-accent text-restaurant-accent hover:opacity-90"
            >
              <Link href="/sign-in">Sign in</Link>
            </Button>
          </div>
          <div className="flex flex-col gap-4">
            <h1 className="max-w-[18ch] font-display text-4xl leading-[1.05] font-bold text-balance sm:text-6xl">
              Simple pricing, per outlet
            </h1>
            <p className="max-w-prose text-lg opacity-90">
              Pay for each outlet for the days you choose. There is no limit on staff, orders,
              tables or menu items.
            </p>
          </div>
        </div>
      </PublicHero>
      <main id="content">
        <PricingSection products={products} />
      </main>
      <SiteFooter />
    </>
  );
}
