import { businessDate as businessDateAt } from "@/lib/time";
import type { Metadata } from "next";
import Link from "next/link";
import { Calculator, Receipt, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { BillScreen } from "@/components/staff/bill-screen";
import { OpenBillPanel } from "@/components/staff/open-bill-panel";
import { can, decide, requireTenantContext } from "@/modules/access";
import { listCustomers } from "@/modules/crm";
import { getTableBoard } from "@/modules/orders";
import {
  getDailyReconciliation,
  getOnlinePaymentSetup,
  issueReceiptToken,
  previewSessionBill,
  type OnlineSetupView,
  type SessionBillPreview,
} from "@/modules/billing";
import { resolveActiveOutlet } from "../../active-outlet";

export const metadata: Metadata = { title: "Billing & Cashier" };
export const dynamic = "force-dynamic";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string; date?: string }>;
}) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Billing" />;

  if (!can(ctx, "billing.view", { branchId: active.id })) {
    return <NoAccess area="Billing" />;
  }

  const { session: sessionIdQuery, date: dateQuery } = await searchParams;
  // The outlet's own business day, not the server's calendar day (Tech_7.1.3).
  const today = businessDateAt(new Date(), active.timezone, active.businessDayCutoff);
  const businessDate = dateQuery ?? today;

  // Fetch live table board to show active tables and their billing status
  const [boardItems, reconciliation] = await Promise.all([
    getTableBoard(ctx, active.id),
    getDailyReconciliation(ctx, active.id, businessDate),
  ]);

  // Active sessions with orders
  const activeSessions = boardItems.filter((t) => t.sessionId !== null);

  // Determine active selected session
  const selectedSessionId =
    sessionIdQuery || (activeSessions.length > 0 ? activeSessions[0]!.sessionId : null);

  let activeBillData = null;
  let billPreview: SessionBillPreview | null = null;
  let billStale = false;
  let receiptToken: string | null = null;
  let onlineSetup: OnlineSetupView = { available: false, attempts: [] };
  let guests: { id: string; name: string; maskedPhone: string }[] = [];
  let selectedTableLabel = "Table";

  if (selectedSessionId) {
    try {
      const selectedTable = boardItems.find((t) => t.sessionId === selectedSessionId);
      if (selectedTable) {
        selectedTableLabel =
          selectedTable.kind === "table"
            ? `Table ${selectedTable.tableLabel}`
            : selectedTable.tableLabel;
      }
      // Reading only: viewing a table must not create a bill. The bill is opened from the "Open bill" button (issue #12).
      const screen = await previewSessionBill(ctx, selectedSessionId);
      activeBillData = screen.bill;
      billPreview = screen.preview;
      billStale = screen.stale;
      if (activeBillData) {
        onlineSetup = await getOnlinePaymentSetup(ctx, activeBillData.id).catch(() => onlineSetup);
      }
      if (activeBillData?.status === "paid") {
        receiptToken = issueReceiptToken(activeBillData.id, active.id, ctx.orgId);
        if (can(ctx, "customers.manage")) {
          guests = (await listCustomers(ctx, { limit: 100 }).catch(() => [])).map((g) => ({
            id: g.id,
            name: g.name ?? "Guest",
            maskedPhone: g.maskedPhone,
          }));
        }
      }
    } catch {
      activeBillData = null;
    }
  }

  const decision = decide(ctx, "discounts.apply");
  const discountLimit =
    ctx.kind === "admin" ? 100 : (decision.limits["discounts.apply"]?.maxPercent ?? 10);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Billing & Cashier"
        description={`Manage guest bills, settle payments, and reconcile cash for ${active.name}.`}
      />

      <Tabs defaultValue="cashier" className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="cashier" className="gap-2">
            <Receipt className="h-4 w-4" />
            <span>Cashier Desk</span>
          </TabsTrigger>
          <TabsTrigger value="reconciliation" className="gap-2">
            <Calculator className="h-4 w-4" />
            <span>Daily Reconciliation</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. Cashier Desk Tab */}
        <TabsContent value="cashier" className="flex flex-col gap-6">
          {/* Table Sessions Selector Bar */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-muted">Open bills:</span>
              <span className="text-xs text-text-muted">
                {activeSessions.length} {activeSessions.length === 1 ? "bill" : "bills"} with open
                orders
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {activeSessions.length === 0 ? (
                <div className="w-full rounded-(--card-radius) border border-dashed border-border p-6 text-center text-sm text-text-muted">
                  No tables, walk-up or takeaway orders are open right now.
                </div>
              ) : (
                activeSessions.map((table) => {
                  const isSelected = table.sessionId === selectedSessionId;
                  const isBillReq = table.status === "bill_requested";

                  return (
                    <Link
                      key={table.sessionId}
                      href={`/app/billing?session=${table.sessionId}`}
                      className={`flex items-center gap-2.5 rounded-(--button-radius) border px-3 py-2 text-sm font-medium transition-colors ${
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground"
                          : isBillReq
                            ? "border-warning bg-warning/10 text-warning hover:bg-warning/20"
                            : "border-border bg-surface hover:bg-surface-muted"
                      }`}
                    >
                      <Table2 className="h-4 w-4" />
                      <span>
                        {table.kind === "table" ? `Table ${table.tableLabel}` : table.tableLabel}
                      </span>
                      {table.guestName ? (
                        <span className="text-xs font-normal opacity-80">{table.guestName}</span>
                      ) : null}
                      {isBillReq ? (
                        <Badge tone="warning" className="text-[10px]">
                          Bill requested
                        </Badge>
                      ) : null}
                      <span className="text-xs font-mono font-semibold">
                        <MoneyText paise={table.totalPaise} />
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Bill Screen */}
          {billPreview && selectedSessionId ? (
            <OpenBillPanel
              sessionId={selectedSessionId}
              tableLabel={selectedTableLabel}
              preview={billPreview}
            />
          ) : activeBillData ? (
            <>
              {billStale && selectedSessionId ? (
                <OpenBillPanel
                  sessionId={selectedSessionId}
                  tableLabel={selectedTableLabel}
                  stale
                />
              ) : null}
              <BillScreen
                bill={activeBillData}
                tableLabel={selectedTableLabel}
                pendingOrdersCount={
                  boardItems.find((t) => t.sessionId === selectedSessionId)?.openOrderCount ?? 0
                }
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
          ) : (
            <div className="rounded-(--card-radius) border border-border bg-surface p-12 text-center text-text-muted">
              <Receipt className="mx-auto mb-3 h-10 w-10 text-text-muted/50" />
              <p className="text-base font-semibold">
                Select an active table above to open its bill.
              </p>
            </div>
          )}
        </TabsContent>

        {/* 2. Daily Reconciliation Tab */}
        <TabsContent value="reconciliation" className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Bills</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono">
                  {reconciliation.totalBillsCount}
                </CardTitle>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Billed</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono">
                  <MoneyText paise={reconciliation.totalBilledPaise} />
                </CardTitle>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Collected</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono text-success">
                  <MoneyText paise={reconciliation.totalPaidPaise} />
                </CardTitle>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Refunded</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono text-danger">
                  <MoneyText paise={reconciliation.totalRefundedPaise} />
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                Tender Breakdown by Payment Method
              </CardTitle>
              <CardDescription>
                Aggregated collections for business day {reconciliation.businessDate}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="divide-y divide-border text-sm">
                {Object.entries(reconciliation.byMethod).map(([method, data]) => (
                  <div key={method} className="flex items-center justify-between py-3">
                    <span className="capitalize font-medium">
                      {method === "upi_manual"
                        ? "UPI"
                        : method === "card_manual"
                          ? "Card"
                          : method === "online"
                            ? "Online"
                            : method}
                    </span>
                    <div className="flex items-center gap-6">
                      <span className="text-xs text-text-muted">
                        {data.count} {data.count === 1 ? "tender" : "tenders"}
                      </span>
                      <span className="font-mono font-semibold">
                        <MoneyText paise={data.amountPaise} />
                      </span>
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between border-t-2 border-border pt-3 text-base font-bold">
                  <span>Net Expected Cash:</span>
                  <MoneyText paise={reconciliation.expectedCashPaise} />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
