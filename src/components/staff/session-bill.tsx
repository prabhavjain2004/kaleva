import { Receipt } from "lucide-react";
import { BillScreen } from "@/components/staff/bill-screen";
import { OpenBillPanel } from "@/components/staff/open-bill-panel";
import { can, decide, type TenantContext } from "@/modules/access";
import {
  billPermissionsFor,
  getOnlinePaymentSetup,
  issueReceiptToken,
  previewSessionBill,
  type OnlineSetupView,
  type SessionBillPreview,
} from "@/modules/billing";
import { listCustomers } from "@/modules/crm";
import type { TableBoardItemView } from "@/modules/orders";

/**
 * The bill of one live session, for the cashier desk and the POS. Looking at a session writes nothing: the bill is opened from the
 * "Open bill" button (issue #12). It is a server component, so a payment, discount or void re-renders it with the new figures.
 */
export async function SessionBill({
  ctx,
  branchId,
  sessionId,
  boardItems,
}: {
  ctx: TenantContext;
  branchId: string;
  sessionId: string;
  boardItems: TableBoardItemView[];
}) {
  const selected = boardItems.find((t) => t.sessionId === sessionId);
  const label = selected
    ? selected.kind === "table"
      ? `Table ${selected.tableLabel}`
      : selected.tableLabel
    : "Table";

  let screen: Awaited<ReturnType<typeof previewSessionBill>> | null = null;
  let onlineSetup: OnlineSetupView = { available: false, attempts: [] };
  let receiptToken: string | null = null;
  let guests: { id: string; name: string; maskedPhone: string }[] = [];
  try {
    screen = await previewSessionBill(ctx, sessionId);
    if (screen.bill) {
      onlineSetup = await getOnlinePaymentSetup(ctx, screen.bill.id).catch(() => onlineSetup);
      if (screen.bill.status === "paid") {
        receiptToken = issueReceiptToken(screen.bill.id, branchId, ctx.orgId);
        if (can(ctx, "customers.manage")) {
          guests = (await listCustomers(ctx, { limit: 100 }).catch(() => [])).map((g) => ({
            id: g.id,
            name: g.name ?? "Guest",
            maskedPhone: g.maskedPhone,
          }));
        }
      }
    }
  } catch {
    screen = null;
  }

  const preview: SessionBillPreview | null = screen?.preview ?? null;
  if (preview) return <OpenBillPanel sessionId={sessionId} tableLabel={label} preview={preview} />;

  if (screen?.bill) {
    const decision = decide(ctx, "discounts.apply");
    const discountLimit = ctx.kind === "admin" ? 100 : (decision.limits["discounts.apply"]?.maxPercent ?? 10);
    return (
      <>
        {screen.stale ? <OpenBillPanel sessionId={sessionId} tableLabel={label} stale /> : null}
        <BillScreen
          bill={screen.bill}
          permissions={billPermissionsFor(ctx, branchId)}
          tableLabel={label}
          pendingOrdersCount={selected?.openOrderCount ?? 0}
          userDiscountLimitPercent={discountLimit}
          receiptToken={receiptToken}
          guests={guests}
          online={{
            available: onlineSetup.available,
            attempts: onlineSetup.attempts.map((a) => ({
              id: a.id,
              status: a.status,
              amountPaise: a.amountPaise,
              failureReason: a.failureReason,
            })),
          }}
        />
      </>
    );
  }

  return (
    <div className="rounded-(--card-radius) border border-border bg-surface p-12 text-center text-text-muted">
      <Receipt className="mx-auto mb-3 h-10 w-10 text-text-muted/50" />
      <p className="text-base font-semibold">We could not load this bill. Refresh the page and try again.</p>
    </div>
  );
}
