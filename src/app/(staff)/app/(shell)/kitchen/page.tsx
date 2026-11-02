import type { Metadata } from "next";
import { NoAccess } from "@/components/shared/page";
import { KitchenBoard } from "@/components/staff/kitchen-board";
import { can, requireTenantContext } from "@/modules/access";
import { listOpenKitchenFlags, listTickets } from "@/modules/orders";
import { listStations } from "@/modules/stations";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Kitchen Board" };
export const dynamic = "force-dynamic";

export default async function KitchenPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Kitchen" />;

  const canView = can(ctx, "tickets.view", { branchId: active.id });
  const canUpdate = can(ctx, "tickets.update", { branchId: active.id });
  if (!canView && !canUpdate) return <NoAccess area="Kitchen" />;

  const canReassign = can(ctx, "tickets.reassign", { branchId: active.id });
  const canCancel = can(ctx, "orders.cancel", { branchId: active.id }) || can(ctx, "voids.issue", { branchId: active.id });
  const canDecline = can(ctx, "orders.confirm", { branchId: active.id });

  const [stations, tickets, flags] = await Promise.all([
    listStations(ctx, active.id),
    listTickets(ctx, active.id),
    listOpenKitchenFlags(ctx, active.id),
  ]);

  return (
    <KitchenBoard
      branchId={active.id}
      initialTickets={tickets}
      stations={stations}
      canUpdate={canUpdate}
      canReassign={canReassign}
      canCancel={canCancel}
      canDecline={canDecline}
      flags={flags}
      canMarkSoldOut={can(ctx, "menu.availability", { branchId: active.id })}
      canResolve={canDecline}
    />
  );
}
