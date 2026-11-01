import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { CounterBoard } from "@/components/staff/counter-board";
import { can, requireTenantContext } from "@/modules/access";
import { getCounterBoard } from "@/modules/orders";
import { getCounterQr } from "@/modules/tables";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Counter" };
export const dynamic = "force-dynamic";

/** The counter board (counter-service.md D6): orders being made and orders ready to hand over, each with its token. */
export default async function CounterPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="the counter" />;
  const allowed = (["orders.create", "tickets.update", "payments.record"] as const).some((p) =>
    can(ctx, p, { branchId: active.id }),
  );
  if (!allowed) return <NoAccess area="the counter" />;

  const canCreate = can(ctx, "orders.create", { branchId: active.id });
  const canQr = can(ctx, "qr.manage", { branchId: active.id });
  const [board, qr] = await Promise.all([
    getCounterBoard(ctx, active.id),
    canQr ? getCounterQr(ctx, active.id) : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Counter"
        description={`Orders at ${active.name}. Tap Ready when it is made, then Collected when the guest has it and has paid.`}
        actions={
          <>
            {qr ? (
              <Button asChild variant="outline">
                <a href={`/app/tables/print?table=${qr.tableId}`} target="_blank" rel="noreferrer">
                  <Printer aria-hidden="true" />
                  Print Counter QR
                </a>
              </Button>
            ) : null}
            {canCreate ? (
              <Button asChild>
                <Link href="/app/orders/new?type=walk_up">
                  <Plus aria-hidden="true" />
                  New order
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <CounterBoard branchId={active.id} initial={board} />
    </div>
  );
}
