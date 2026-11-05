import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { BUSINESS } from "@/lib/business";

const LINKS = [
  { href: "/pricing", label: "Pricing" },
  { href: "/refunds", label: "Refunds" },
  { href: "/shipping", label: "Delivery" },
  { href: "/contact", label: "Contact" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/sign-in", label: "Sign in" },
] as const;

/** The footer every public page ends with. It links every policy page, so a payment reviewer can find them from anywhere. */
export function SiteFooter() {
  return (
    <footer className="mt-4 border-t border-border bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 text-base text-text-muted">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Logo />
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5">
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="inline-flex min-h-11 items-center underline underline-offset-4"
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
        <p>
          Powered by{" "}
          <a
            href={BUSINESS.website}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            {BUSINESS.legalName}
          </a>
          . {BUSINESS.addressLines.slice(0, 2).join(", ")}. {BUSINESS.email}, {BUSINESS.phone}.
        </p>
      </div>
    </footer>
  );
}
