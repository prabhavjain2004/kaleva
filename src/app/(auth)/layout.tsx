import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { PublicHero } from "@/components/shared/public-hero";
import { ThemeToggle } from "@/components/shared/theme-toggle";

/** An accent header with the logo, then one centred card on a plain background, max width 400px (UX_1.1.1). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center pt-safe">
      <PublicHero overlap className="w-full">
        <div className="mx-auto flex w-full max-w-100 items-center justify-between py-2">
          <Link href="/" aria-label="Kaleva home" className="rounded-full">
            <Logo onAccent />
          </Link>
        </div>
      </PublicHero>
      <main
        id="content"
        className="relative z-10 -mt-8 flex w-full max-w-100 flex-1 flex-col gap-6 px-4 pb-12"
      >
        <div className="flex flex-col gap-6 rounded-2xl border border-border bg-surface p-5 shadow-float">
          {children}
        </div>
        <ThemeToggle className="self-center" />
      </main>
    </div>
  );
}
