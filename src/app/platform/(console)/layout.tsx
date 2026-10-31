import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlatformFrame } from "@/components/platform/platform-frame";
import { PlatformNav } from "@/components/platform/platform-nav";
import { currentPlatformAdmin } from "@/modules/platform";
import { platformSignOutNow } from "../actions";

export const dynamic = "force-dynamic";

export default async function PlatformConsoleLayout({ children }: { children: React.ReactNode }) {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");
  return (
    <PlatformFrame>
      <header className="flex items-center justify-between gap-3 px-4 py-3 md:px-8">
        <div className="flex items-center gap-2 text-primary font-semibold">
          <ShieldCheck className="size-6" aria-hidden="true" />
          <span className="text-lg">Kaleva Platform</span>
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
      <PlatformNav />
      <main id="content" className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
        {children}
      </main>
    </PlatformFrame>
  );
}
