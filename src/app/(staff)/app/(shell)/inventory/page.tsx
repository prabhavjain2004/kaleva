import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionForm, SelectField, SwitchField, TextField } from "@/components/shared/action-form";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { MoneyText } from "@/components/shared/money-text";
import { formatInZone } from "@/lib/time";
import { can, requireTenantContext } from "@/modules/access";
import {
  STOCK_UNITS,
  formatQuantity,
  getBackOfficeSettings,
  getStockValuation,
  listIngredients,
  listMovements,
} from "@/modules/inventory";
import { planLacks, UpgradeNotice } from "../../module-gate";
import { resolveActiveOutlet } from "../../active-outlet";
import {
  adjustStockAction,
  createIngredientAction,
  receiveStockAction,
  saveBackOfficeSettingsAction,
  transferStockAction,
  updateIngredientAction,
  wasteStockAction,
} from "./actions";

export const metadata: Metadata = { title: "Stock" };
export const dynamic = "force-dynamic";

const REASON_LABEL: Record<string, string> = {
  opening: "Opening stock",
  purchase_receipt: "Received",
  order_consumed: "Used by an order",
  order_restored: "Given back",
  waste: "Written off",
  adjustment: "Count",
  transfer_in: "Moved in",
  transfer_out: "Moved out",
};

/** Stock (UX_9.1.1): a list with low-stock chips, one fast form to enter stock, and a ledger that cannot be edited. */
export default async function StockPage() {
  const ctx = await requireTenantContext();
  const { active, outlets } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "inventory.view", { branchId: active.id })) return <NoAccess area="Stock" />;
  if (await planLacks(ctx, "inventory")) return <UpgradeNotice what="Stock" addon="inventory" />;

  const canManage = can(ctx, "inventory.manage", { branchId: active.id });
  const [items, movements, valuation, settings] = await Promise.all([
    listIngredients(ctx, active.id),
    listMovements(ctx, active.id, { limit: 30 }),
    getStockValuation(ctx, active.id),
    getBackOfficeSettings(ctx),
  ]);
  const options = items.filter((i) => i.active).map((i) => ({ value: i.id, label: `${i.name} (${i.unit})` }));
  const low = items.filter((i) => i.low || i.negative);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stock"
        description={`What is on the shelf at ${active.name}, what it is worth, and where it went.`}
        actions={
          <>
            <Link href="/app/inventory/recipes" className="text-primary underline underline-offset-4">
              Recipes
            </Link>
            <Link href="/app/purchases" className="text-primary underline underline-offset-4">
              Purchases
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Stock value</CardDescription>
            <CardTitle className="text-2xl">
              <MoneyText paise={valuation.totalPaise} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Items</CardDescription>
            <CardTitle className="text-2xl">{items.filter((i) => i.active).length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Running low or below zero</CardDescription>
            <CardTitle className="text-2xl">{low.length}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>On the shelf</CardTitle>
          <CardDescription>Stock used by orders is taken off automatically when automatic deduction is on. It never stops an order.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {items.length === 0 ? (
            <p className="text-text-muted">No stock items yet. Add the first one below.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  <TableHead className="text-right">Alert at</TableHead>
                  <TableHead className="text-right">Cost per unit</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium">{i.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatQuantity(i.onHandMilli)} {i.unit}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {i.minStock > 0 ? `${formatQuantity(i.minStock)} ${i.unit}` : "None"}
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={i.costPaisePerUnit} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={i.valuePaise} />
                    </TableCell>
                    <TableCell>
                      {i.negative ? (
                        <Badge tone="danger">Below zero</Badge>
                      ) : i.low ? (
                        <Badge tone="warning">Running low</Badge>
                      ) : !i.active ? (
                        <Badge>Switched off</Badge>
                      ) : (
                        <Badge tone="success">OK</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Add a stock item</CardTitle>
              <CardDescription>For example flour in kg, milk in l, or buns in pcs.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={createIngredientAction} submit="Add item" pending="Adding">
                <input type="hidden" name="branchId" value={active.id} />
                <TextField name="name" label="Name" required />
                <SelectField name="unit" label="Counted in" options={STOCK_UNITS.map((u) => ({ value: u, label: u }))} />
                <TextField name="openingQuantity" label="On the shelf now" type="number" step="0.001" min="0" defaultValue="0" />
                <TextField name="minStock" label="Alert me at" type="number" step="0.001" min="0" defaultValue="0" hint="Zero means no alert." />
                <TextField name="cost" label="Cost of one unit (rupees)" inputMode="decimal" />
              </ActionForm>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Enter stock</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                <ActionForm action={receiveStockAction} submit="Receive" pending="Saving">
                  <input type="hidden" name="branchId" value={active.id} />
                  <SelectField name="ingredientId" label="Item" options={options} />
                  <TextField name="quantity" label="Quantity received" type="number" step="0.001" min="0" required />
                  <TextField name="cost" label="Cost of one unit (rupees)" inputMode="decimal" required />
                  <TextField name="note" label="Note" />
                </ActionForm>
                <ActionForm action={adjustStockAction} submit="Save count" pending="Saving" submitVariant="outline">
                  <input type="hidden" name="branchId" value={active.id} />
                  <SelectField name="ingredientId" label="Count an item" options={options} />
                  <TextField name="counted" label="Quantity you counted" type="number" step="0.001" min="0" required />
                  <TextField name="reason" label="Why" hint="For example weekly count." required />
                </ActionForm>
                <ActionForm action={wasteStockAction} submit="Write off" pending="Saving" submitVariant="outline">
                  <input type="hidden" name="branchId" value={active.id} />
                  <SelectField name="ingredientId" label="Write off an item" options={options} />
                  <TextField name="quantity" label="Quantity" type="number" step="0.001" min="0" required />
                  <TextField name="reason" label="Why" hint="For example spoiled or dropped." required />
                </ActionForm>
                {outlets.length > 1 ? (
                  <ActionForm action={transferStockAction} submit="Move stock" pending="Moving" submitVariant="outline">
                    <input type="hidden" name="fromBranchId" value={active.id} />
                    <SelectField name="ingredientId" label={`Move an item out of ${active.name}`} options={options} />
                    <SelectField
                      name="toBranchId"
                      label="To outlet"
                      options={outlets.filter((o) => o.id !== active.id).map((o) => ({ value: o.id, label: o.name }))}
                    />
                    <TextField name="quantity" label="Quantity" type="number" step="0.001" min="0" required />
                    <TextField name="note" label="Note" />
                  </ActionForm>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {canManage && items.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Change an item</CardTitle>
            <CardDescription>Rename it, change its alert level, or switch it off. The unit cannot change once stock has moved.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y divide-border">
            {items.map((i) => (
              <ActionForm key={i.id} action={updateIngredientAction} submit="Save" pending="Saving" className="py-3 sm:flex-row sm:items-end">
                <input type="hidden" name="branchId" value={active.id} />
                <input type="hidden" name="ingredientId" value={i.id} />
                <TextField name="name" label="Name" defaultValue={i.name} className="flex-1" />
                <TextField name="minStock" label={`Alert at (${i.unit})`} type="number" step="0.001" min="0" defaultValue={i.minStock / 1000} />
                <SwitchField name="active" label="In use" defaultChecked={i.active} />
              </ActionForm>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Ledger</CardTitle>
          <CardDescription>Every change to stock, newest first. Nothing here can be edited: a mistake is fixed with a new entry.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {movements.length === 0 ? (
            <p className="text-text-muted">Nothing has moved yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>What happened</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>{formatInZone(m.createdAt, active.timezone)}</TableCell>
                    <TableCell>{m.ingredientName}</TableCell>
                    <TableCell>{REASON_LABEL[m.reason] ?? m.reason}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {m.quantityMilli > 0 ? "+" : ""}
                      {formatQuantity(m.quantityMilli)} {m.unit}
                    </TableCell>
                    <TableCell className="text-text-muted">{m.note ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {ctx.kind === "admin" ? (
        <Card>
          <CardHeader>
            <CardTitle>Limits</CardTitle>
            <CardDescription>Shared by stock, purchases and expenses. Leave a limit empty for none.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveBackOfficeSettingsAction} submit="Save limits" pending="Saving">
              <SwitchField
                name="allowNegativeStock"
                label="Allow written-off or moved stock to go below zero"
                description="Orders can always use stock, even when the count is behind."
                defaultChecked={settings.allowNegativeStock}
              />
              <TextField
                name="purchaseLimit"
                label="A purchase order above this needs an Admin to send it (rupees)"
                inputMode="decimal"
                defaultValue={settings.purchaseApprovalAbovePaise === null ? "" : settings.purchaseApprovalAbovePaise / 100}
              />
              <TextField
                name="expenseLimit"
                label="An expense above this needs someone else to approve it (rupees)"
                inputMode="decimal"
                defaultValue={settings.expenseApprovalAbovePaise === null ? "" : settings.expenseApprovalAbovePaise / 100}
              />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
