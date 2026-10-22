import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { PlatformLoginForm } from "@/components/platform/platform-login-form";
import { PlatformFrame } from "@/components/platform/platform-frame";
import { currentPlatformAdmin } from "@/modules/platform";
import { platformCodeAction, platformPasswordAction } from "../actions";

export const metadata: Metadata = {
  title: "Platform sign-in",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/** The Super Admin sign-in (UX_1.6.1): its own page, a visible "Platform" label, not linked from the public site. */
export default async function PlatformLoginPage() {
  if (await currentPlatformAdmin()) redirect("/platform");
  return (
    <PlatformFrame>
      <main
        id="content"
        className="mx-auto flex min-h-dvh w-full max-w-100 flex-col justify-center gap-6 px-4 py-10"
      >
        <div className="flex items-center gap-2 text-primary">
          <ShieldCheck className="size-6" aria-hidden="true" />
          <span className="text-lg font-semibold">Kaleva Platform</span>
        </div>
        <h1 className="text-3xl font-semibold">Platform sign-in</h1>
        <p className="text-text-muted">
          For the Kaleva team only. You will need your authenticator app.
        </p>
        <PlatformLoginForm
          passwordAction={platformPasswordAction}
          codeAction={platformCodeAction}
        />
      </main>
    </PlatformFrame>
  );
}
