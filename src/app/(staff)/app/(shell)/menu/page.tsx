import type { Metadata } from "next";
import Link from "next/link";
import { Camera, Download, Eye, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { HistoryDrawer } from "@/components/menu/history-drawer";
import { ItemEditor } from "@/components/menu/item-editor";
import { MenuBuilder } from "@/components/menu/menu-builder";
import type { OutletRow } from "@/components/menu/outlets-tab";
import { MenuRunnerProvider } from "@/components/menu/use-menu-run";
import { can, requireTenantContext } from "@/modules/access";
import { getOnboarding } from "@/modules/onboarding";
import {
  canCatalogue,
  getBuilderMenu,
  getItemOutletDifferences,
  getMenuLookups,
  getPreviewMenu,
} from "@/modules/menu";
import { listStations } from "@/modules/stations";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Menu" };
export const dynamic = "force-dynamic";

type Search = { category?: string; item?: string };

export default async function MenuPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireTenantContext();
  if (!can(ctx, "menu.view")) return <NoAccess area="the menu" />;
  const sp = await searchParams;
  const { active, outlets } = await resolveActiveOutlet(ctx);

  const [menu, lookups] = await Promise.all([getBuilderMenu(ctx), getMenuLookups(ctx)]);
  const preview = active ? await getPreviewMenu(ctx, active.id) : null;
  const counters = active ? await listStations(ctx, active.id) : [];
  // An Admin who is still setting up gets a way back to the setup steps from here.
  const settingUp = ctx.kind === "admin" && !(await getOnboarding(ctx)).completed;

  const perms = {
    manage: canCatalogue(ctx, "menu.manage"),
    publish: canCatalogue(ctx, "menu.publish"),
    availability: active
      ? can(ctx, "menu.availability", { branchId: active.id }) ||
        can(ctx, "menu.manage", { branchId: active.id })
      : false,
  };

  const top = menu.categories.filter((c) => c.parentId === null);
  const selectedItem =
    sp.item && sp.item !== "new" ? (menu.items.find((i) => i.id === sp.item) ?? null) : null;
  const selectedCategoryId =
    selectedItem?.categoryId ??
    (sp.category && menu.categories.some((c) => c.id === sp.category) ? sp.category : null) ??
    top[0]?.id ??
    null;
  const isNew = sp.item === "new" && perms.manage && selectedCategoryId !== null;
  const editorOpen = isNew || selectedItem !== null;

  const soldOut = preview ? preview.menu.items.filter((i) => i.soldOut).map((i) => i.id) : [];
  const thumbs: Record<string, string> = {};
  if (preview) {
    for (const i of menu.items) {
      const media = i.imageAssetId ? preview.media[i.imageAssetId] : undefined;
      if (media) thumbs[i.id] = media.url;
    }
  }

  let outletRows: OutletRow[] | null = null;
  if (selectedItem && outlets.length > 1) {
    const rows = await getItemOutletDifferences(ctx, selectedItem.id);
    outletRows = rows.map((r) => ({
      ...r,
      canManage: can(ctx, "menu.manage", { branchId: r.branchId }),
      canAvailability:
        can(ctx, "menu.availability", { branchId: r.branchId }) ||
        can(ctx, "menu.manage", { branchId: r.branchId }),
    }));
  }

  const editor = editorOpen ? (
    <ItemEditor
      key={selectedItem?.id ?? "new"}
      item={selectedItem}
      defaultCategoryId={selectedCategoryId ?? ""}
      categories={menu.categories}
      groups={menu.groups}
      taxRateNames={lookups.taxRateNames}
      counters={counters.map((c) => ({ key: c.key, name: c.name }))}
      image={
        selectedItem?.imageAssetId && preview?.media[selectedItem.imageAssetId]
          ? { id: selectedItem.imageAssetId, url: preview.media[selectedItem.imageAssetId]!.url }
          : null
      }
      schedule={menu.schedules.find((s) => s.itemId === selectedItem?.id)?.windows ?? []}
      outlet={active ? { id: active.id, name: active.name } : null}
      soldOutHere={selectedItem ? soldOut.includes(selectedItem.id) : false}
      outlets={outletRows}
      perms={perms}
      backHref={selectedCategoryId ? `/app/menu?category=${selectedCategoryId}` : "/app/menu"}
    />
  ) : null;

  return (
    <MenuRunnerProvider>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Menu"
          description={
            outlets.length > 1 && active
              ? `What guests can order. Prices and sold out switches below are for ${active.name}.`
              : "What guests can order, with prices, sizes and extras."
          }
          actions={
            <>
              {settingUp ? (
                <Button asChild size="sm">
                  <Link href="/app/setup?step=menu">Back to setup</Link>
                </Button>
              ) : null}
              <HistoryDrawer />
              {active ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/app/menu/preview">
                    <Eye aria-hidden="true" />
                    Preview
                  </Link>
                </Button>
              ) : null}
              {perms.manage ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/app/menu/import/photo">
                    <Camera aria-hidden="true" />
                    From photos
                  </Link>
                </Button>
              ) : null}
              {perms.manage ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/app/menu/import">
                    <Upload aria-hidden="true" />
                    Import
                  </Link>
                </Button>
              ) : null}
              <Button asChild variant="outline" size="sm">
                {/* A file download from a route handler, not a page, so a plain link is right. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/app/menu/export">
                  <Download aria-hidden="true" />
                  Export
                </a>
              </Button>
            </>
          }
        />
        <MenuBuilder
          categories={menu.categories}
          items={menu.items}
          schedules={menu.schedules}
          selectedCategoryId={selectedCategoryId}
          selectedItemId={isNew ? "new" : (selectedItem?.id ?? null)}
          soldOut={soldOut}
          thumbs={thumbs}
          activeBranchId={active?.id ?? null}
          perms={perms}
          editor={editor}
        />
      </div>
    </MenuRunnerProvider>
  );
}
