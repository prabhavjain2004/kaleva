import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlatformFrame } from "@/components/platform/platform-frame";
import { currentPlatformAdmin } from "@/modules/platform";
import { platformSignOutNow } from "../actions";

export const dynamic = "force-dynamic";

export default async function PlatformConsoleLayout({ children }: { children: React.ReactNode }) {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");
  return (
    <PlatformFrame>
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-8">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2 text-primary font-semibold">
            <ShieldCheck className="size-6" aria-hidden="true" />
            <span className="text-lg">Kaleva Platform</span>
          </div>
          <nav className="hidden items-center gap-4 text-sm md:flex">
            <Link href="/platform" className="hover:text-primary transition-colors">
              Restaurants
            </Link>
            <Link href="/platform/plans" className="hover:text-primary transition-colors">
              Plans
            </Link>
            <Link href="/platform/flags" className="hover:text-primary transition-colors">
              Feature Flags
            </Link>
            <Link href="/platform/system" className="hover:text-primary transition-colors">
              System config
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-text-muted sm:inline">{admin.email}</span>
          <form action={platformSignOutNow}>
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main id="content" className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
        {children}
      </main>
    </PlatformFrame>
  );
}
