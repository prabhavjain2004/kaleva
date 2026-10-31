import type { Metadata } from "next";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { requireTenantContext } from "@/modules/access";
import { getBusinessView } from "@/modules/reports";

export const metadata: Metadata = { title: "All outlets" };
export const dynamic = "force-dynamic";

/**
 * The whole business on one screen (braindump chains, issue 36): today's sales, bills and average bill for every outlet
 * the person can see reports for, which outlets are open, and what needs a look. It only shows numbers. Confirming orders,
 * the kitchen and billing stay on each outlet's own screens, so an owner who can only read reports cannot act from here.
 */
export default async function BusinessPage() {
  const ctx = await requireTenantContext();
  const view = await getBusinessView(ctx);
  if (view.outlets.length === 0) return <NoAccess area="reports" />;

  const { totals } = view;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="All outlets"
        description="Today at every outlet you can see. Switch to an outlet to work its orders, kitchen or bills."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Sales today</CardDescription>
            <CardTitle className="text-2xl">
              <MoneyText paise={totals.netSalesPaise} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Bills</CardDescription>
            <CardTitle className="text-2xl">{totals.billsCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Average bill</CardDescription>
            <CardTitle className="text-2xl">
              <MoneyText paise={totals.aovPaise} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Outlets open</CardDescription>
            <CardTitle className="text-2xl">
              {totals.openOutlets} of {view.outlets.length}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {view.exceptions.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-warning" aria-hidden="true" />
              Needs a look
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {view.exceptions.map((e) => (
                <li key={`${e.branchId}-${e.kind}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <span className="font-medium">{e.outletName}</span>
                  <span className="text-text-muted">{e.message}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>By outlet</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Outlet</TableHead>
                  <TableHead>Now</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Bills</TableHead>
                  <TableHead className="text-right">Average bill</TableHead>
                  <TableHead className="text-right">Late orders</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.outlets.map((o) => (
                  <TableRow key={o.branchId}>
                    <TableCell className="font-medium">{o.name}</TableCell>
                    <TableCell>
                      <Badge tone={o.open ? "success" : "neutral"}>{o.open ? "Open" : "Closed"}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={o.netSalesPaise} />
                    </TableCell>
                    <TableCell className="text-right">{o.billsCount}</TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={o.aovPaise} />
                    </TableCell>
                    <TableCell className="text-right">{o.lateOrders}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
