import type { Metadata } from "next";
import { NoAccess } from "@/components/shared/page";
import { OrdersBoard } from "@/components/staff/orders-board";
import { can, requireTenantContext } from "@/modules/access";
import { confirmAllOrders, listBranchOrders } from "@/modules/orders";
import { getOrderConfirmationMode } from "@/modules/outlets";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Orders" />;

  const branch = { branchId: active.id };
  const canView = can(ctx, "orders.view", branch);
  const canConfirm = can(ctx, "orders.confirm", branch);
  if (!canView && !canConfirm) return <NoAccess area="Orders" />;

  const { orderConfirmationRequired } = await getOrderConfirmationMode(ctx, active.id);

  // Confirmation is off, so nothing should be waiting. Anything left over from before it was switched off would
  // otherwise sit unseen with no way to reach the kitchen, so confirm it now. This is safe to repeat.
  if (!orderConfirmationRequired && canConfirm) await confirmAllOrders(ctx, active.id);

  const board = canView ? await listBranchOrders(ctx, active.id) : { orders: [] };

  return (
    <OrdersBoard
      orders={board.orders}
      serverNow={new Date().toISOString()}
      branchId={active.id}
      canConfirm={canConfirm}
      canCreate={can(ctx, "orders.create", branch)}
      canServe={can(ctx, "tickets.update", branch)}
      canCancel={can(ctx, "orders.cancel", branch)}
      canVoid={can(ctx, "voids.issue", branch)}
      orderConfirmationRequired={orderConfirmationRequired}
    />
  );
}
