import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { PublicHero } from "@/components/shared/public-hero";
import { SiteFooter } from "@/components/public/site-footer";

export const metadata: Metadata = {
  title: "Privacy notice",
  description:
    "What NexGen FC, which provides Kaleva, and the restaurants that use it do with your details.",
};

/**
 * The privacy notice (PRD_4.5.4). Plain words about the two groups of people whose details we handle: guests who order, and staff
 * who sign in. It must be reviewed by a person qualified in data protection law before real restaurants use the product.
 */
export default function PrivacyPage() {
  return (
    <>
      <PublicHero>
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          <Link href="/" aria-label="Kaleva home" className="self-start">
            <Logo onAccent />
          </Link>
          <h1 className="font-display text-4xl font-bold">Privacy notice</h1>
          <p className="opacity-90">Last updated 22 October 2026.</p>
        </div>
      </PublicHero>
      <main id="content" className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-8">
        <section
          aria-labelledby="provider"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="provider" className="text-2xl font-semibold">
            Who we are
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
            , the registered entity behind it. In this notice, &ldquo;we&rdquo; and &ldquo;us&rdquo;
            mean NexGen FC.
          </p>
        </section>

        <section
          aria-labelledby="guests"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="guests" className="text-2xl font-semibold">
            If you order at a table
          </h2>
          <p>
            When you place your first order we ask for your name and mobile number. The restaurant
            uses them to reach you about that order. We do not use your number to recognise you on
            another visit, and we do not send you marketing.
          </p>
          <ul className="list-disc pl-6">
            <li>
              Your number is stored scrambled (encrypted). Staff see only the last few digits unless
              they have been given permission to see all of it.
            </li>
            <li>Other people at your table see your name, never your number.</li>
            <li>
              If the restaurant adds you to its guest list, it can recognise your Google account
              when you come back and show you a welcome and your points. Only the restaurant can
              make that link, never a number typed into the form. Tap &ldquo;Forget me&rdquo; on the
              menu to remove it. The restaurant keeps its bills, as the law requires.
            </li>
            <li>
              Your details belong to the restaurant that took the order. No other restaurant can see
              them.
            </li>
            <li>
              Browsing a menu needs nothing from you. We do not record the camera picture when you
              scan a table code.
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="staff"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="staff" className="text-2xl font-semibold">
            If you work at a restaurant
          </h2>
          <p>
            We keep your name, work email and what you have access to. Important changes you make
            are recorded with your name and the time, so the restaurant can see who did what.
          </p>
        </section>

        <section
          aria-labelledby="keep"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="keep" className="text-2xl font-semibold">
            How long we keep things
          </h2>
          <p>
            Orders and bills are kept for as long as the restaurant needs them for its accounts. A
            restaurant can ask for its data to be removed when it stops using Kaleva.
          </p>
        </section>

        <section
          aria-labelledby="ask"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2 id="ask" className="text-2xl font-semibold">
            Asking about your details
          </h2>
          <p>
            Ask the restaurant you ordered from, or the restaurant you work for. They can look up,
            correct or remove what they hold about you.
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
