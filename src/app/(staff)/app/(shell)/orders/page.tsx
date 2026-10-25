import type { Metadata } from "next";
import { NoAccess } from "@/components/shared/page";
import { OrdersInbox } from "@/components/staff/orders-inbox";
import { can, requireTenantContext } from "@/modules/access";
import { confirmAllOrders, listPendingOrders } from "@/modules/orders";
import { getOrderConfirmationMode } from "@/modules/outlets";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Orders Inbox" };
export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Orders" />;

  const canView = can(ctx, "orders.view", { branchId: active.id });
  const canConfirm = can(ctx, "orders.confirm", { branchId: active.id });
  const canCreate = can(ctx, "orders.create", { branchId: active.id });
  if (!canView && !canConfirm) return <NoAccess area="Orders" />;

  const { orderConfirmationRequired } = await getOrderConfirmationMode(ctx, active.id);

  // Confirmation is off, so nothing should be waiting. Anything left over from before it was switched off would
  // otherwise sit unseen with no way to reach the kitchen, so confirm it now. This is safe to repeat.
  if (!orderConfirmationRequired && canConfirm) await confirmAllOrders(ctx, active.id);

  const orders = orderConfirmationRequired
    ? await listPendingOrders(ctx, active.id)
    : [];

  return (
    <OrdersInbox
      initialOrders={orders}
      branchId={active.id}
      canConfirm={canConfirm}
      canCreate={canCreate}
      orderConfirmationRequired={orderConfirmationRequired}
    />
  );
}
