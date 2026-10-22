import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/shared/logo";
import { resolveStaffRequest } from "@/modules/access";

/**
 * The onboarding wizard (UX_2.1.1) has its own plain layout: no sidebar, one task at a time, and a clear way out. Progress
 * saves as the person moves on, so leaving is always safe.
 */
export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  const req = await resolveStaffRequest();
  if (!req) redirect("/sign-in");
  if (!req.ctx) redirect("/app");
  if (req.ctx.kind !== "admin") redirect("/app/dashboard");
  return (
    <div className="min-h-dvh bg-bg">
      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 pt-safe">
        <Link href="/app/dashboard" aria-label="Kaleva overview">
          <Logo />
        </Link>
        <Link href="/app/dashboard" className="inline-flex min-h-11 items-center px-2 font-medium text-primary underline underline-offset-4">
          Save and finish later
        </Link>
      </header>
      <main id="content" className="mx-auto w-full max-w-5xl px-4 py-6 pb-16 md:px-8">
        {children}
      </main>
    </div>
  );
}
