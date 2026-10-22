import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";
import { HeroDemo } from "@/components/landing/hero-demo";
import { JsonLd } from "@/components/public/json-ld";

export const metadata: Metadata = {
  title: "Kaleva: guests order from their phones, your kitchen gets the ticket",
  description:
    "Guests scan the code on their table and order from their phones. Your team sees every order the moment it lands, from the kitchen to the bill.",
};

const STEPS = [
  { title: "Scan", body: "A guest scans the code on the table. No app, no account." },
  { title: "Order", body: "They pick dishes, sizes and extras. Friends at the same table add to the same bill." },
  { title: "Kitchen", body: "Your team confirms the order, or it goes straight through. Each counter gets its own ticket." },
  { title: "Bill", body: "One bill for the table. Cash or card, split how guests like, then the table is free again." },
] as const;

const FEATURES = [
  {
    who: "For your guests",
    items: ["The menu with photos, veg and non-veg marks, and what is sold out right now", "Orders from every phone at the table go on one bill", "A simple view of each order, from waiting to served"],
  },
  {
    who: "For your kitchen and floor",
    items: ["A ticket for each kitchen counter the moment an order is confirmed", "Waiter calls and bill requests on one screen", "Staff see only what their role needs"],
  },
  {
    who: "For owners",
    items: ["Prices, sizes, extras and outlet differences in one menu", "Daily closing and reports that match the bills", "Every sensitive change is recorded with who made it"],
  },
] as const;

const QUESTIONS = [
  { q: "Do guests need to install anything?", a: "No. They scan the code on the table and the menu opens in their phone's browser." },
  { q: "Can I check orders before they reach the kitchen?", a: "Yes. Turn on confirmation and your team accepts each order first. Turn it off and orders go straight through." },
  { q: "Can several people at one table order?", a: "Yes. Everyone orders from their own phone and all of it lands on one bill for the table." },
  { q: "Is it only for one restaurant?", a: "No. One outlet or a chain. Each outlet has its own tables, hours and, where you want, its own prices." },
  { q: "What do guests have to give us?", a: "A name and a mobile number when they place their first order, so the restaurant can reach them about it." },
] as const;

export default function Home() {
  return (
    <>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/" aria-label="Kaleva home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1 sm:gap-3">
            <a href="#how" className="hidden min-h-11 items-center px-2 text-base sm:inline-flex">
              How it works
            </a>
            <a href="#features" className="hidden min-h-11 items-center px-2 text-base sm:inline-flex">
              Features
            </a>
            <Button asChild variant="outline">
              <Link href="/sign-in">Sign in</Link>
            </Button>
            <Button asChild className="hidden sm:inline-flex">
              <Link href="/sign-up">Create your restaurant</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main id="content">
        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:items-center lg:py-20">
          <div className="flex flex-col items-start gap-6">
            <h1 className="max-w-[16ch] font-display text-4xl leading-[1.05] font-bold text-balance sm:text-6xl">
              Your guests order from their phones. Your kitchen gets the ticket.
            </h1>
            <p className="max-w-prose text-lg text-text-muted">
              Guests scan, order and settle the bill at the table. Your team sees every order the moment it lands, from the kitchen counter to the cash drawer.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/sign-up">Create your restaurant</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </div>
          </div>
          <HeroDemo />
        </section>

        <section id="how" aria-labelledby="how-h" className="border-y border-border bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-14">
            <h2 id="how-h" className="font-display text-3xl font-bold">
              From the table to the till
            </h2>
            <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex flex-col gap-2 border-t-2 border-primary pt-3">
                  <span className="font-mono text-sm text-text-muted">Step {i + 1}</span>
                  <h3 className="text-xl font-semibold">{s.title}</h3>
                  <p className="text-text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="features" aria-labelledby="features-h" className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-14">
          <h2 id="features-h" className="font-display text-3xl font-bold">
            What each person gets
          </h2>
          <div className="grid gap-8 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.who} className="flex flex-col gap-3">
                <h3 className="text-xl font-semibold">{f.who}</h3>
                <ul className="flex flex-col gap-2 text-text-muted">
                  {f.items.map((item) => (
                    <li key={item} className="border-l-2 border-border-strong pl-3">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="chains-h" className="border-y border-border bg-primary-soft">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-12">
            <h2 id="chains-h" className="font-display text-3xl font-bold">
              One outlet or a chain
            </h2>
            <p className="max-w-prose text-lg">
              Start with one restaurant and add outlets when you grow. They share one menu, and each outlet can change prices, hide dishes or mark things sold out for itself. Staff only reach the outlets you give them.
            </p>
          </div>
        </section>

        <section aria-labelledby="faq-h" className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-14">
          <h2 id="faq-h" className="font-display text-3xl font-bold">
            Questions people ask
          </h2>
          <div className="flex flex-col divide-y divide-border rounded-(--card-radius) border border-border bg-surface">
            {QUESTIONS.map((item) => (
              <details key={item.q} className="group p-4">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-lg font-medium">{item.q}</summary>
                <p className="pt-2 text-text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-base text-text-muted">
          <Logo />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5">
            <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Privacy
            </Link>
            <Link href="/terms" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Terms
            </Link>
            <Link href="/sign-in" className="inline-flex min-h-11 items-center underline underline-offset-4">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Kaleva", applicationCategory: "BusinessApplication", operatingSystem: "Web" }} />
    </>
  );
}
