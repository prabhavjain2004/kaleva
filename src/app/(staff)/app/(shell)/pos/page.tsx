import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { PosScreen, type PosView } from "@/components/staff/pos-screen";
import { SessionBill } from "@/components/staff/session-bill";
import { can, requireTenantContext } from "@/modules/access";
import {
  getCounterBoard,
  getTableBoard,
  listOrderableTables,
  loadStaffOrderMenu,
  SERVICE_TYPES,
  type TableBoardItemView,
} from "@/modules/orders";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "POS" };
export const dynamic = "force-dynamic";

type Search = { view?: string; type?: string; table?: string; session?: string };

const VIEWS: readonly PosView[] = ["order", "bill", "counter"];

/**
 * The POS: take an order, see the table's bill and work the counter board from one screen. It needs `orders.create`; the bill
 * tab shows only to people who may see bills, and every action on it still checks its own permission on the server.
 */
export default async function PosPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "orders.create", { branchId: active.id })) {
    return <NoAccess area="the POS" />;
  }

  const sp = await searchParams;
  const canBill = can(ctx, "billing.view", { branchId: active.id });
  const canSeeFloor =
    can(ctx, "sessions.view", { branchId: active.id }) || can(ctx, "tables.view", { branchId: active.id });

  const [menu, tables, board, counter] = await Promise.all([
    loadStaffOrderMenu(ctx, active.id),
    listOrderableTables(ctx, active.id),
    canSeeFloor ? getTableBoard(ctx, active.id) : Promise.resolve<TableBoardItemView[]>([]),
    getCounterBoard(ctx, active.id),
  ]);

  const tableFromLink = tables.find((t) => t.id === sp.table);
  const typeFromLink = SERVICE_TYPES.find((t) => t === sp.type);
  const serviceType = tableFromLink ? "dine_in" : (typeFromLink ?? (tables.length > 0 ? "dine_in" : "walk_up"));
  const billSessionId = canBill && sp.session ? sp.session : null;
  const asked = VIEWS.find((v) => v === sp.view);
  const view: PosView = asked === "bill" && !billSessionId ? "order" : (asked ?? "order");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="POS"
        description={`Take orders, send them to the kitchen and take payment for ${active.name}.`}
      />
      <PosScreen
        branchId={active.id}
        menu={menu}
        tables={tables}
        board={board}
        counter={counter}
        canBill={canBill}
        initialView={view}
        initialTarget={{
          serviceType,
          tableId: serviceType === "dine_in" ? (tableFromLink?.id ?? null) : null,
        }}
        billSessionId={billSessionId}
        billSlot={
          billSessionId ? (
            <SessionBill ctx={ctx} branchId={active.id} sessionId={billSessionId} boardItems={board} />
          ) : null
        }
      />
    </div>
  );
}
