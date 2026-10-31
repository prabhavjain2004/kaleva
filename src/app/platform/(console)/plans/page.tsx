import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, SwitchField, TextAreaField, TextField } from "@/components/shared/action-form";
import { PageHeader } from "@/components/shared/page";
import { formatPaise } from "@/lib/money";
import { currentPlatformAdmin } from "@/modules/platform";
import { listCatalog, readBillingSettings, type CatalogProduct } from "@/modules/subscriptions";
import { durationLabel } from "@/modules/subscriptions/client";
import { saveBillingConfigAction, savePriceAction, saveProductAction } from "../../actions";

export const metadata: Metadata = {
  title: "Plans and pricing | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

const REASON_HINT = "Saved with the change in the activity log. At least 10 characters.";

/**
 * Plans and pricing (Super Admin). Everything a restaurant is charged is edited here: what is sold, the price per outlet for each
 * number of days, and the trial, payment window and reminder rules. Nothing is fixed in the app. A new price applies to
 * payments started after it is saved.
 */
export default async function PlatformPlansPage() {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");
  const [catalog, settings] = await Promise.all([listCatalog(), readBillingSettings()]);
  const { config } = settings;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Plans and pricing"
        description="What Kaleva sells, what it costs per outlet, and the rules for trials, payment deadlines and reminders. Changes apply to the next payment started."
      />

      <Card>
        <CardHeader>
          <CardTitle>Trial, payment window and reminders</CardTitle>
          <CardDescription>
            {settings.changedAt ? `Last changed ${dateFormat.format(settings.changedAt)}.` : "Showing the starting values. Save to make them your own."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveBillingConfigAction} submit="Save billing settings" pending="Saving">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                name="trialDays"
                label="Free trial (days)"
                hint="For a new restaurant. 0 means no trial. Trial ending never deletes data."
                inputMode="numeric"
                defaultValue={config.trialDays}
              />
              <TextField
                name="trialAddons"
                label="Add-ons included in the trial"
                hint="Product keys separated by commas, for example inventory. Leave empty for none."
                defaultValue={config.trialAddons.join(", ")}
              />
              <TextField
                name="graceHours"
                label="Payment window after the paid time ends (hours)"
                hint="The POS keeps working this long while payment is awaited. Add-ons pause straight away. Counted from the exact end time."
                inputMode="numeric"
                defaultValue={config.graceHours}
              />
              <TextField
                name="finalWarningHours"
                label="Final warning (hours before the deadline)"
                inputMode="numeric"
                defaultValue={config.finalWarningHours}
              />
              <TextField
                name="reminderDays"
                label="Renewal reminders (days before the paid time ends)"
                hint="Separated by commas, for example 7, 3."
                defaultValue={config.reminderDays.join(", ")}
              />
              <TextField
                name="gstPercent"
                label="GST included in the price (%)"
                hint="Used to split the tax out of the amount on each invoice. Confirm with your accountant."
                inputMode="decimal"
                defaultValue={config.gstRateBp / 100}
              />
            </div>
            <SwitchField
              name="addonAlignWithCore"
              label="Line add-ons up with the core subscription"
              description="An add-on bought part-way through a period is charged only until the core subscription ends, so both renew together."
              defaultChecked={config.addonAlignWithCore}
            />
            <TextAreaField name="reason" label="Why are you changing this?" hint={REASON_HINT} rows={2} />
          </ActionForm>
        </CardContent>
      </Card>

      {catalog.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}

      <Card>
        <CardHeader>
          <CardTitle>Add an add-on</CardTitle>
          <CardDescription>
            A new optional module restaurants can switch on per outlet. Prices are added after it is created. The app needs the module itself
            to exist before it does anything, so only add one that has been built.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveProductAction} submit="Add add-on" pending="Adding">
            <input type="hidden" name="kind" value="addon" />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="name" label="Name" />
              <TextField name="slug" label="Key" hint="Letters, numbers and dashes. Cannot be changed later." />
            </div>
            <TextAreaField name="description" label="Description" rows={2} />
            <div className="grid gap-4 sm:grid-cols-3">
              <SwitchField name="active" label="Active" defaultChecked />
              <SwitchField name="sellable" label="Can be bought" />
              <TextField name="sortOrder" label="Order" inputMode="numeric" defaultValue={50} />
            </div>
            <TextAreaField name="reason" label="Why are you adding it?" hint={REASON_HINT} rows={2} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}

function ProductCard({ product }: { product: CatalogProduct }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{product.name}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{product.kind === "core" ? "Core subscription" : "Add-on"}</Badge>
            <Badge tone={product.active ? "success" : "neutral"}>{product.active ? "Active" : "Retired"}</Badge>
            {product.sellable ? null : <Badge tone="warning">Not for sale</Badge>}
          </div>
        </div>
        <CardDescription>
          Key <span className="font-mono">{product.slug}</span>. Prices are per outlet for the number of days shown, tax included.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-text-muted">
                <th className="py-2 pr-3 font-medium">Covers</th>
                <th className="py-2 pr-3 font-medium">Price per outlet</th>
                <th className="py-2 pr-3 font-medium">Per 30 days</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {product.prices.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-3 text-text-muted">
                    No prices yet. Add one below.
                  </td>
                </tr>
              ) : (
                product.prices.map((p) => (
                  <tr key={p.id} className="border-b border-border/60">
                    <td className="py-2 pr-3">{durationLabel(p.durationDays)}</td>
                    <td className="py-2 pr-3 font-mono">{formatPaise(p.pricePaise)}</td>
                    <td className="py-2 pr-3 font-mono text-text-muted">{formatPaise(Math.round((p.pricePaise * 30) / p.durationDays))}</td>
                    <td className="py-2">
                      <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "On sale" : "Off"}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <details className="rounded-(--card-radius) border border-border p-4">
          <summary className="cursor-pointer text-sm font-medium">Set a price</summary>
          <ActionForm action={savePriceAction} submit="Save price" pending="Saving" className="mt-4">
            <input type="hidden" name="productId" value={product.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                name="durationDays"
                label="Covers"
                hint="Choose an existing length to change its price."
                options={[...new Set([30, 90, 180, 360, ...product.prices.map((p) => p.durationDays)])]
                  .sort((a, b) => a - b)
                  .map((d) => ({ value: String(d), label: durationLabel(d) }))}
              />
              <TextField name="price" label="Price per outlet (rupees)" inputMode="decimal" hint="Tax included." />
            </div>
            <SwitchField name="active" label="On sale" description="Off removes this length from checkout." defaultChecked />
            <TextAreaField name="reason" label="Why are you changing this price?" hint={REASON_HINT} rows={2} />
          </ActionForm>
        </details>

        <details className="rounded-(--card-radius) border border-border p-4">
          <summary className="cursor-pointer text-sm font-medium">Edit the product</summary>
          <ActionForm action={saveProductAction} submit="Save product" pending="Saving" className="mt-4">
            <input type="hidden" name="id" value={product.id} />
            <TextField name="name" label="Name" defaultValue={product.name} />
            <TextAreaField name="description" label="Description" defaultValue={product.description} rows={2} />
            <div className="grid gap-4 sm:grid-cols-3">
              <SwitchField name="active" label="Active" defaultChecked={product.active} />
              <SwitchField
                name="sellable"
                label="Can be bought"
                description={product.kind === "addon" ? "Off keeps it out of checkout, for example before launch." : undefined}
                defaultChecked={product.sellable}
              />
              <TextField name="sortOrder" label="Order" inputMode="numeric" defaultValue={product.sortOrder} />
            </div>
            <TextAreaField name="reason" label="Why are you changing it?" hint={REASON_HINT} rows={2} />
          </ActionForm>
        </details>
      </CardContent>
    </Card>
  );
}
