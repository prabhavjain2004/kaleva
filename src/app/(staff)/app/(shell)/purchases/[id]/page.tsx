import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionForm, SwitchField, TextField } from "@/components/shared/action-form";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { isAppError } from "@/lib/errors";
import { can, requireTenantContext } from "@/modules/access";
import { formatQuantity } from "@/modules/inventory";
import { getPurchaseOrder } from "@/modules/purchasing";
import { planLacks, UpgradeNotice } from "../../../module-gate";
import { cancelPurchaseOrderAction, receivePurchaseOrderAction, sendPurchaseOrderAction } from "../actions";

export const metadata: Metadata = { title: "Purchase order" };
export const dynamic = "force-dynamic";

/** One order: its lines, what has arrived, and the three things you can do with it (UX_9.2.1). */
export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireTenantContext();
  if (!can(ctx, "purchases.manage")) return <NoAccess area="Purchases" />;
  if (await planLacks(ctx, "inventory")) return <UpgradeNotice what="Purchases" addon="inventory" />;
  const po = await getPurchaseOrder(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.code === "not_found") return null;
    throw e;
  });
  if (!po) notFound();

  const open = po.status === "sent" || po.status === "partially_received";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${po.poNumber}: ${po.supplierName}`}
        description={po.expectedOn ? `Expected on ${po.expectedOn}.` : undefined}
        actions={
          <>
            <Badge tone={po.status === "received" ? "success" : "primary"}>{po.status.replace("_", " ")}</Badge>
            <Link href="/app/purchases" className="text-primary underline underline-offset-4">
              All orders
            </Link>
          </>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Items</CardTitle>
          <CardDescription>Total <MoneyText paise={po.totalPaise} />. Shortfalls show in the Short column.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Ordered</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Short</TableHead>
                <TableHead className="text-right">Cost each</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {po.lines.map((l) => {
                const short = l.orderedMilli - l.receivedMilli;
                return (
                  <TableRow key={l.id}>
                    <TableCell>{l.ingredientName}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQuantity(l.orderedMilli)} {l.unit}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQuantity(l.receivedMilli)} {l.unit}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {short > 0 ? <span className="font-medium text-warning">{formatQuantity(short)} {l.unit}</span> : "None"}
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={l.unitCostPaise} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {po.status === "draft" ? (
        <Card>
          <CardContent className="flex flex-wrap gap-4 pt-6">
            <ActionForm action={sendPurchaseOrderAction} submit="Send order" pending="Sending">
              <input type="hidden" name="poId" value={po.id} />
            </ActionForm>
            <ActionForm action={cancelPurchaseOrderAction} submit="Cancel order" pending="Cancelling" submitVariant="outline" className="sm:flex-row sm:items-end">
              <input type="hidden" name="poId" value={po.id} />
              <TextField name="reason" label="Why" required />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {open ? (
        <Card>
          <CardHeader>
            <CardTitle>Receive a delivery</CardTitle>
            <CardDescription>Enter what arrived. The cost on the delivery is the cost that counts.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={receivePurchaseOrderAction} submit="Record delivery" pending="Saving">
              <input type="hidden" name="poId" value={po.id} />
              {po.lines.map((l, i) => (
                <div key={l.id} className="grid gap-3 sm:grid-cols-[1fr_8rem_8rem]">
                  <input type="hidden" name={`line_${i}`} value={l.id} />
                  <p className="pt-2 font-medium sm:pt-8">{l.ingredientName}</p>
                  <TextField name={`quantity_${i}`} label={`Arrived (${l.unit})`} type="number" step="0.001" min="0" />
                  <TextField name={`cost_${i}`} label="Cost each" inputMode="decimal" defaultValue={l.unitCostPaise / 100} hint="Rupees" />
                </div>
              ))}
              <SwitchField name="closeShort" label="Close the order with what has arrived" description="Use this when the rest is not coming." />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {po.status === "sent" ? (
        <Card>
          <CardContent className="pt-6">
            <ActionForm action={cancelPurchaseOrderAction} submit="Cancel order" pending="Cancelling" submitVariant="outline" className="sm:flex-row sm:items-end">
              <input type="hidden" name="poId" value={po.id} />
              <TextField name="reason" label="Why" required />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
