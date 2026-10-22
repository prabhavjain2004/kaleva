import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, Info } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { PhoneFrame } from "@/components/shared/phone-frame";
import { GuestMenu } from "@/components/menu/guest-menu";
import { PreviewControls } from "@/components/menu/preview-controls";
import { can, requireTenantContext } from "@/modules/access";
import { getPreviewMenu } from "@/modules/menu";
import { zonedTimeToUtc } from "@/lib/time";
import { resolveActiveOutlet } from "../../../active-outlet";

export const metadata: Metadata = {
  title: "Menu preview",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Search = { outlet?: string; at?: string };

/** Staff-only preview (Tech_3.4.2, UX_3.4.1): the menu as guests would see it, with unpublished dishes marked. */
export default async function PreviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireTenantContext();
  if (!can(ctx, "menu.view")) return <NoAccess area="the menu" />;
  const sp = await searchParams;
  const { active, outlets } = await resolveActiveOutlet(ctx);
  const outlet = outlets.find((o) => o.id === sp.outlet) ?? active;
  if (!outlet) return <NoAccess area="the menu" />;

  let at: Date | undefined;
  const match = sp.at ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(sp.at) : null;
  if (match) at = zonedTimeToUtc(match[1] as string, match[2] as string, outlet.timezone);

  const preview = await getPreviewMenu(ctx, outlet.id, at);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Menu preview"
        description={`How ${outlet.name} looks to guests${match ? ` at ${match[2]} on ${match[1]}` : " right now"}.`}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/app/menu">
              <ChevronLeft aria-hidden="true" />
              Back to the menu
            </Link>
          </Button>
        }
      />
      <PreviewControls
        outlets={outlets.map((o) => ({ id: o.id, name: o.name }))}
        outletId={outlet.id}
        at={match ? (sp.at ?? "") : ""}
      />
      <Alert tone="info" className="flex items-start gap-2">
        <Info className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <span>Preview. Customers cannot see unpublished items.</span>
      </Alert>
      <PhoneFrame className="max-w-sm">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <GuestMenu menu={preview.menu} media={preview.media} staffNotes compact />
        </div>
      </PhoneFrame>
    </div>
  );
}
