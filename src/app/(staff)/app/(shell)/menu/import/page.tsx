import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { ImportWizard } from "@/components/menu/import-wizard";
import { requireTenantContext } from "@/modules/access";
import { canCatalogue } from "@/modules/menu";

export const metadata: Metadata = { title: "Import a menu" };
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const ctx = await requireTenantContext();
  if (!canCatalogue(ctx, "menu.manage")) return <NoAccess area="menu import" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Import a menu"
        description="Bring your dishes in from a spreadsheet. We check the file first and import nothing until every row is right."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/app/menu">
              <ChevronLeft aria-hidden="true" />
              Back to the menu
            </Link>
          </Button>
        }
      />
      <ImportWizard />
    </div>
  );
}
