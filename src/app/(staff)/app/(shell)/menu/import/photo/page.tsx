import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { PhotoImport } from "@/components/menu/photo-import";
import { requireTenantContext } from "@/modules/access";
import { canCatalogue, getMenuLookups } from "@/modules/menu";
import { readingEnabled } from "@/modules/menu-extract";

export const metadata: Metadata = { title: "Menu from photos or a PDF" };
export const dynamic = "force-dynamic";

export default async function PhotoImportPage() {
  const ctx = await requireTenantContext();
  if (!canCatalogue(ctx, "menu.manage")) return <NoAccess area="menu import" />;
  const lookups = await getMenuLookups(ctx);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Menu from photos or a PDF"
        description="Take photos of your menu or upload a PDF. We read it, you check every dish, and only then is anything added."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/app/menu">
              <ChevronLeft aria-hidden="true" />
              Back to the menu
            </Link>
          </Button>
        }
      />
      <PhotoImport
        enabled={await readingEnabled(ctx)}
        taxRateNames={lookups.taxRateNames}
        stationKeys={lookups.stationKeys}
        canPublish={canCatalogue(ctx, "menu.publish")}
      />
    </div>
  );
}
