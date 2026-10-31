import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";
import { PublicHero } from "@/components/shared/public-hero";
import { HeroDemo } from "@/components/landing/hero-demo";
import { JsonLd } from "@/components/public/json-ld";

export const metadata: Metadata = {
  title: "Kaleva: guests order from their phones, your kitchen gets the ticket",
  description:
    "Guests scan the code on their table and order from their phones. Your team sees every order the moment it lands, from the kitchen to the bill.",
};

const STEPS = [
  { title: "Scan", body: "A guest scans the code on the table. No app, no account." },
  {
    title: "Order",
    body: "They pick dishes, sizes and extras. Friends at the same table add to the same bill.",
  },
  {
    title: "Kitchen",
    body: "Your team confirms the order, or it goes straight through. Each counter gets its own ticket.",
  },
  {
    title: "Bill",
    body: "One bill for the table. Cash or card, split how guests like, then the table is free again.",
  },
] as const;

const FEATURES = [
  {
    who: "For your guests",
    items: [
      "The menu with photos, veg and non-veg marks, and what is sold out right now",
      "Orders from every phone at the table go on one bill",
      "A simple view of each order, from waiting to served",
    ],
  },
  {
    who: "For your kitchen and floor",
    items: [
      "A ticket for each kitchen counter the moment an order is confirmed",
      "Waiter calls and bill requests on one screen",
      "Staff see only what their role needs",
    ],
  },
  {
    who: "For owners",
    items: [
      "Prices, sizes, extras and outlet differences in one menu",
      "Daily closing and reports that match the bills",
      "Every sensitive change is recorded with who made it",
    ],
  },
] as const;

const QUESTIONS = [
  {
    q: "Do guests need to install anything?",
    a: "No. They scan the code on the table and the menu opens in their phone's browser.",
  },
  {
    q: "Can I check orders before they reach the kitchen?",
    a: "Yes. Turn on confirmation and your team accepts each order first. Turn it off and orders go straight through.",
  },
  {
    q: "Can several people at one table order?",
    a: "Yes. Everyone orders from their own phone and all of it lands on one bill for the table.",
  },
  {
    q: "Is it only for one restaurant?",
    a: "No. One outlet or a chain. Each outlet has its own tables, hours and, where you want, its own prices.",
  },
  {
    q: "What do guests have to give us?",
    a: "A name and a mobile number when they place their first order, so the restaurant can reach them about it.",
  },
] as const;

export default function Home() {
  return (
    <>
      <PublicHero className="rounded-b-[2rem] pb-12 lg:pb-16">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:gap-14">
          <div className="flex items-center justify-between gap-3">
            <Link href="/" aria-label="Kaleva home" className="rounded-full">
              <Logo onAccent />
            </Link>
            <nav aria-label="Main" className="flex items-center gap-1 sm:gap-3">
              <a href="#how" className="hidden min-h-11 items-center px-2 text-base sm:inline-flex">
                How it works
              </a>
              <a
                href="#features"
                className="hidden min-h-11 items-center px-2 text-base sm:inline-flex"
              >
                Features
              </a>
              <Button
                asChild
                shape="pill"
                className="bg-restaurant-on-accent text-restaurant-accent hover:opacity-90"
              >
                <Link href="/sign-in">Sign in</Link>
              </Button>
              <Button
                asChild
                shape="pill"
                variant="ghost"
                className="hidden border border-restaurant-on-accent/40 text-restaurant-on-accent hover:bg-[color-mix(in_srgb,var(--color-restaurant-on-accent)_16%,transparent)] sm:inline-flex"
              >
                <Link href="/sign-up">Create your restaurant</Link>
              </Button>
            </nav>
          </div>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:items-center">
            <div className="flex flex-col items-start gap-6">
              <h1 className="max-w-[16ch] font-display text-4xl leading-[1.05] font-bold text-balance sm:text-6xl">
                Your guests order from their phones. Your kitchen gets the ticket.
              </h1>
              <p className="max-w-prose text-lg opacity-90">
                Guests scan, order and settle the bill at the table. Your team sees every order the
                moment it lands, from the kitchen counter to the cash drawer.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  asChild
                  size="lg"
                  shape="pill"
                  className="bg-restaurant-on-accent text-restaurant-accent shadow-float hover:opacity-90"
                >
                  <Link href="/sign-up">Create your restaurant</Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  shape="pill"
                  variant="ghost"
                  className="border border-restaurant-on-accent/40 text-restaurant-on-accent hover:bg-[color-mix(in_srgb,var(--color-restaurant-on-accent)_16%,transparent)]"
                >
                  <Link href="/sign-in">Sign in</Link>
                </Button>
              </div>
            </div>
            <div className="rounded-3xl border border-border bg-surface p-4 text-text shadow-overlay">
              <HeroDemo />
            </div>
          </div>
        </div>
      </PublicHero>

      <main id="content">
        <section id="how" aria-labelledby="how-h">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-14">
            <h2 id="how-h" className="font-display text-3xl font-bold">
              From the table to the till
            </h2>
            <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li
                  key={s.title}
                  className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
                >
                  <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft font-mono text-sm font-semibold text-primary">
                    <span className="sr-only">Step </span>
                    {i + 1}
                  </span>
                  <h3 className="text-xl font-semibold">{s.title}</h3>
                  <p className="text-text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="features"
          aria-labelledby="features-h"
          className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-14"
        >
          <h2 id="features-h" className="font-display text-3xl font-bold">
            What each person gets
          </h2>
          <div className="grid gap-8 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div
                key={f.who}
                className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-sm"
              >
                <h3 className="text-xl font-semibold">{f.who}</h3>
                <ul className="flex flex-col gap-2 text-text-muted">
                  {f.items.map((item) => (
                    <li key={item} className="rounded-xl bg-surface-sunken px-3 py-2">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="chains-h" className="mx-auto max-w-6xl px-4">
          <div className="flex flex-col gap-3 rounded-3xl bg-primary-soft px-6 py-10 sm:px-10">
            <h2 id="chains-h" className="font-display text-3xl font-bold">
              One outlet or a chain
            </h2>
            <p className="max-w-prose text-lg">
              Start with one restaurant and add outlets when you grow. They share one menu, and each
              outlet can change prices, hide dishes or mark things sold out for itself. Staff only
              reach the outlets you give them.
            </p>
          </div>
        </section>

        <section
          aria-labelledby="faq-h"
          className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-14"
        >
          <h2 id="faq-h" className="font-display text-3xl font-bold">
            Questions people ask
          </h2>
          <div className="flex flex-col gap-3">
            {QUESTIONS.map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border border-border bg-surface p-4 shadow-sm open:border-primary"
              >
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-lg font-medium">
                  {item.q}
                </summary>
                <p className="pt-2 text-text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="mt-4 border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-base text-text-muted md:grid md:grid-cols-[1fr_auto_1fr]">
          <Logo />
          <p className="order-last w-full text-center md:order-none md:w-auto">
            Powered by{" "}
            <a
              href="https://nexgenfc.tech"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              NexGen FC
            </a>
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 md:justify-self-end">
            <Link
              href="/privacy"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              Privacy
            </Link>
            <Link
              href="/terms"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              Terms
            </Link>
            <Link
              href="/sign-in"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              Sign in
            </Link>
          </nav>
        </div>
        <p className="mx-auto max-w-6xl px-4 pb-6 text-base text-text-muted">
          Powered by{" "}
          <a
            href="https://nexgenfc.tech"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center underline underline-offset-4"
          >
            NexGen FC
          </a>
        </p>
      </footer>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: "Kaleva",
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web",
        }}
      />
    </>
  );
}
