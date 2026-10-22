import type { Metadata } from "next";
import { NoAccess } from "@/components/shared/page";
import { OrdersInbox } from "@/components/staff/orders-inbox";
import { can, requireTenantContext } from "@/modules/access";
import { listPendingOrders } from "@/modules/orders";
import { getOutletSettings } from "@/modules/outlets";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Orders Inbox" };
export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Orders" />;

  const canView = can(ctx, "orders.view", { branchId: active.id });
  const canConfirm = can(ctx, "orders.confirm", { branchId: active.id });
  if (!canView && !canConfirm) return <NoAccess area="Orders" />;

  const { settings } = await getOutletSettings(ctx, active.id);
  const orderConfirmationRequired = settings.orderConfirmationRequired;

  const orders = orderConfirmationRequired
    ? await listPendingOrders(ctx, active.id)
    : [];

  return (
    <OrdersInbox
      initialOrders={orders}
      branchId={active.id}
      canConfirm={canConfirm}
      orderConfirmationRequired={orderConfirmationRequired}
    />
  );
}
