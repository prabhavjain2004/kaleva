import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { PublicHero } from "@/components/shared/public-hero";
import { SiteFooter } from "@/components/public/site-footer";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The terms for using Kaleva, provided by NexGen FC.",
};

/** The terms of use. Short and plain; they need a legal review before real restaurants use the product. */
export default function TermsPage() {
  return (
    <>
      <PublicHero>
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          <Link href="/" aria-label="Kaleva home" className="self-start">
            <Logo onAccent />
          </Link>
          <h1 className="font-display text-4xl font-bold">Terms of use</h1>
          <p className="opacity-90">Last updated 22 October 2026.</p>
        </div>
      </PublicHero>
      <main id="content" className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-8">
        <section
          aria-labelledby="provider"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="provider" className="text-2xl font-semibold">
            Who provides Kaleva
          </h2>
          <p>
            Kaleva is provided by{" "}
            <a
              href="https://nexgenfc.tech"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              NexGen FC
            </a>
            , the registered entity behind it. In these terms, &ldquo;we&rdquo; and &ldquo;us&rdquo;
            mean NexGen FC.
          </p>
        </section>
        <section
          aria-labelledby="who"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="who" className="text-2xl font-semibold">
            Who these terms are for
          </h2>
          <p>
            Kaleva is a service that restaurants use to take orders at the table and run their
            service. A restaurant is responsible for its menu, its prices, its taxes and the food it
            serves.
          </p>
        </section>
        <section
          aria-labelledby="guests"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="guests" className="text-2xl font-semibold">
            If you order as a guest
          </h2>
          <p>
            Your order is a request to the restaurant. The restaurant can decline it. The price you
            are charged is the price on the restaurant bill. Please give your real name and number
            so the restaurant can reach you.
          </p>
        </section>
        <section
          aria-labelledby="staff"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="staff" className="text-2xl font-semibold">
            If you run a restaurant
          </h2>
          <p>
            Keep your sign-in details to yourself and give each person their own. You are
            responsible for what your team does with the access you give them. Do not use Kaleva for
            anything unlawful.
          </p>
        </section>
        <section
          aria-labelledby="payments"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="payments" className="text-2xl font-semibold">
            Paying for Kaleva, and autopay
          </h2>
          <p>
            A restaurant pays for Kaleva for each outlet, for a number of days. Payments are handled
            by Razorpay, and we never see your card or UPI details. You can pay once, or choose
            autopay: you approve it once, and we then charge the same amount every 30 days until you
            stop it. You can stop autopay at any time under Your plan. Stopping it means no further
            charges, and the days you have already paid for stay. Our refund and cancellation policy
            says when a payment is refunded.
          </p>
        </section>
        <section
          aria-labelledby="changes"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="changes" className="text-2xl font-semibold">
            Changes
          </h2>
          <p>We may update these terms. The date above says when they last changed.</p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
