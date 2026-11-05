import type { Metadata } from "next";
import Link from "next/link";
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
      <PublicHero>
        <div className="mx-auto flex max-w-6xl flex-col gap-5">
          <Link href="/" aria-label="Kaleva home" className="self-start">
            <Logo onAccent />
          </Link>
          <p className="max-w-prose opacity-90">
            Guests order from their phones and your kitchen gets the ticket. Here is what it costs.
          </p>
        </div>
      </PublicHero>
      <main id="content">
        <PricingSection products={products} headingLevel={1} />
      </main>
      <SiteFooter />
    </>
  );
}
