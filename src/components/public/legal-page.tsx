import * as React from "react";
import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { PublicHero } from "@/components/shared/public-hero";
import { SiteFooter } from "./site-footer";

/** The frame the policy and contact pages share: the accent header, a short intro, cards of plain text, the footer. */
export function LegalPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <PublicHero>
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          <Link href="/" aria-label="Kaleva home" className="self-start">
            <Logo onAccent />
          </Link>
          <h1 className="font-display text-4xl font-bold">{title}</h1>
          <p className="opacity-90">{intro}</p>
        </div>
      </PublicHero>
      <main id="content" className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-8">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}

export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-5 shadow-sm"
    >
      <h2 id={id} className="text-2xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
