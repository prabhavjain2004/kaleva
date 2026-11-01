import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionForm, SelectField, SwitchField, TextAreaField, TextField } from "@/components/shared/action-form";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { can, requireTenantContext } from "@/modules/access";
import { listIngredients } from "@/modules/inventory";
import { listPurchaseOrders, listSupplierInvoices, listSuppliers } from "@/modules/purchasing";
import { planLacks, UpgradeNotice } from "../../module-gate";
import { resolveActiveOutlet } from "../../active-outlet";
import {
  createPurchaseOrderAction,
  createSupplierAction,
  markSupplierInvoicePaidAction,
  recordSupplierInvoiceAction,
  updateSupplierAction,
} from "./actions";

export const metadata: Metadata = { title: "Purchases" };
export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  sent: "Sent",
  partially_received: "Part received",
  received: "Received",
  cancelled: "Cancelled",
};
const NEW_LINES = 5;

/** Purchase orders (UX_9.2.1): Draft, Sent, Received. Suppliers and their invoices sit below. */
export default async function PurchasesPage() {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "purchases.manage", { branchId: active.id })) return <NoAccess area="Purchases" />;
  if (await planLacks(ctx, "inventory")) return <UpgradeNotice what="Purchases" addon="inventory" />;

  const [orders, suppliers, invoices, ingredients] = await Promise.all([
    listPurchaseOrders(ctx, active.id),
    listSuppliers(ctx),
    listSupplierInvoices(ctx, active.id),
    listIngredients(ctx, active.id),
  ]);
  const supplierOptions = suppliers.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }));
  const itemOptions = [{ value: "", label: "Choose an item" }, ...ingredients.filter((i) => i.active).map((i) => ({ value: i.id, label: `${i.name} (${i.unit})` }))];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Purchases" description={`Orders to suppliers for ${active.name}, and what arrived.`} actions={<Link href="/app/inventory" className="text-primary underline underline-offset-4">Stock</Link>} />

      <Card>
        <CardHeader>
          <CardTitle>Orders</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {orders.length === 0 ? (
            <p className="text-text-muted">No orders yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Expected</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link href={`/app/purchases/${o.id}`} className="font-medium text-primary underline underline-offset-4">
                        {o.poNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{o.supplierName}</TableCell>
                    <TableCell>
                      <Badge tone={o.status === "received" ? "success" : o.status === "cancelled" ? "neutral" : "primary"}>{STATUS_LABEL[o.status] ?? o.status}</Badge>
                    </TableCell>
                    <TableCell>{o.expectedOn ?? ""}</TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={o.totalPaise} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New order</CardTitle>
            <CardDescription>It starts as a draft. Send it when it is ready.</CardDescription>
          </CardHeader>
          <CardContent>
            {supplierOptions.length === 0 || itemOptions.length < 2 ? (
              <p className="text-text-muted">Add a supplier and at least one stock item first.</p>
            ) : (
              <ActionForm action={createPurchaseOrderAction} submit="Create order" pending="Creating">
                <input type="hidden" name="branchId" value={active.id} />
                <SelectField name="supplierId" label="Supplier" options={supplierOptions} />
                <TextField name="expectedOn" label="Expected on" type="date" />
                {Array.from({ length: NEW_LINES }, (_, i) => (
                  <div key={i} className="grid gap-3 sm:grid-cols-[1fr_6rem_7rem]">
                    <SelectField name={`ingredient_${i}`} label={i === 0 ? "Item" : `Item ${i + 1}`} options={itemOptions} />
                    <TextField name={`quantity_${i}`} label="Quantity" type="number" step="0.001" min="0" />
                    <TextField name={`cost_${i}`} label="Cost each" inputMode="decimal" hint="Rupees" />
                  </div>
                ))}
                <TextAreaField name="notes" label="Note" />
              </ActionForm>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Suppliers</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <ul className="flex flex-col divide-y divide-border">
              {suppliers.map((s) => (
                <li key={s.id} className="py-3">
                  <ActionForm action={updateSupplierAction} submit="Save" pending="Saving">
                    <input type="hidden" name="supplierId" value={s.id} />
                    <TextField name="name" label="Name" defaultValue={s.name} />
                    <TextField name="phone" label="Phone" defaultValue={s.phone} />
                    <TextField name="email" label="Email" type="email" defaultValue={s.email} />
                    <TextField name="gstin" label="GSTIN" defaultValue={s.gstin} />
                    <TextField name="contactName" label="Contact person" defaultValue={s.contactName} />
                    <TextField name="notes" label="Notes" defaultValue={s.notes} />
                    <SwitchField name="active" label="In use" defaultChecked={s.active} />
                  </ActionForm>
                </li>
              ))}
            </ul>
            <ActionForm action={createSupplierAction} submit="Add supplier" pending="Adding">
              <TextField name="name" label="New supplier" required />
              <TextField name="phone" label="Phone" />
              <TextField name="email" label="Email" type="email" />
              <TextField name="gstin" label="GSTIN" />
            </ActionForm>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Supplier invoices</CardTitle>
          <CardDescription>Bills from suppliers, with a due date. Mark them paid when you pay.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {invoices.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>{i.supplierName}</TableCell>
                    <TableCell>{i.invoiceNumber}</TableCell>
                    <TableCell>{i.dueDate ?? ""}</TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={i.amountPaise} />
                    </TableCell>
                    <TableCell>
                      {i.status === "paid" ? (
                        <Badge tone="success">Paid</Badge>
                      ) : (
                        <ActionForm action={markSupplierInvoicePaidAction} submit="Mark paid" pending="Saving" submitVariant="outline">
                          <input type="hidden" name="invoiceId" value={i.id} />
                        </ActionForm>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
          {supplierOptions.length > 0 ? (
            <ActionForm action={recordSupplierInvoiceAction} submit="Record invoice" pending="Saving">
              <input type="hidden" name="branchId" value={active.id} />
              <SelectField name="supplierId" label="Supplier" options={supplierOptions} />
              <TextField name="invoiceNumber" label="Invoice number" required />
              <TextField name="invoiceDate" label="Invoice date" type="date" required />
              <TextField name="dueDate" label="Due date" type="date" />
              <TextField name="amount" label="Amount (rupees)" inputMode="decimal" required />
            </ActionForm>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
