import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { StaffOrderScreen } from "@/components/staff/staff-order-screen";
import { can, requireTenantContext } from "@/modules/access";
import { listOrderableTables, loadStaffOrderMenu, SERVICE_TYPES } from "@/modules/orders";
import { resolveActiveOutlet } from "../../../active-outlet";

export const metadata: Metadata = { title: "New order" };
export const dynamic = "force-dynamic";

type Search = { type?: string; table?: string };

/** The screen where staff build an order for a table, a walk-up guest or takeaway from the live menu. */
export default async function NewOrderPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "orders.create", { branchId: active.id })) {
    return <NoAccess area="placing orders" />;
  }

  const sp = await searchParams;
  const [menu, tables] = await Promise.all([
    loadStaffOrderMenu(ctx, active.id),
    listOrderableTables(ctx, active.id),
  ]);

  const tableFromLink = tables.find((t) => t.id === sp.table);
  const typeFromLink = SERVICE_TYPES.find((t) => t === sp.type);
  const initialType = tableFromLink ? "dine_in" : (typeFromLink ?? (tables.length > 0 ? "dine_in" : "walk_up"));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New order"
        description={`Take an order for a guest at ${active.name}. It goes straight to the kitchen.`}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/app/orders">
              <ChevronLeft aria-hidden="true" />
              Back to orders
            </Link>
          </Button>
        }
      />
      <StaffOrderScreen
        branchId={active.id}
        menu={menu}
        tables={tables}
        initialType={initialType}
        initialTableId={tableFromLink?.id ?? null}
      />
    </div>
  );
}
