import Link from "next/link";
import { Logo } from "@/components/shared/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";

/** Single centred column on a plain background, max width 400px (UX_1.1.1). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pt-safe">
      <header className="flex w-full max-w-100 items-center justify-between py-6">
        <Link href="/" aria-label="Kaleva home" className="rounded-(--button-radius)">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>
      <main id="content" className="flex w-full max-w-100 flex-1 flex-col gap-6 pb-12">{children}</main>
    </div>
  );
}
