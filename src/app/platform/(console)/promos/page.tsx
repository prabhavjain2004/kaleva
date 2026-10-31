import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, SwitchField, TextAreaField, TextField } from "@/components/shared/action-form";
import { PageHeader } from "@/components/shared/page";
import { formatPaise } from "@/lib/money";
import { currentPlatformAdmin } from "@/modules/platform";
import { listCatalog, listPromos, type PromoView } from "@/modules/subscriptions";
import { savePromoAction } from "../../actions";

export const metadata: Metadata = {
  title: "Promo codes | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const REASON_HINT = "Saved with the change in the activity log. At least 10 characters.";

/** A date for a date input, as the Indian calendar day (YYYY-MM-DD). */
function dateInput(d: Date | null): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

function summary(p: PromoView): string {
  return p.discountType === "percent" ? `${(p.percentBp ?? 0) / 100}% off` : `${formatPaise(p.amountPaise ?? 0)} off`;
}

/**
 * Promo codes (Super Admin). A code is a temporary offer applied to one payment. It never changes the normal price. Checkout
 * shows the original price, the discount and what is left to pay.
 */
export default async function PlatformPromosPage() {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");
  const [promos, catalog] = await Promise.all([listPromos(), listCatalog()]);
  const products = catalog.filter((p) => p.active);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Promo codes"
        description="Temporary offers an owner can enter at checkout. Codes are checked on the server every time."
      />

      <Card>
        <CardHeader>
          <CardTitle>New promo code</CardTitle>
          <CardDescription>Percentage or fixed amount, with dates, limits and the products it covers.</CardDescription>
        </CardHeader>
        <CardContent>
          <PromoForm products={products} submit="Create code" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Codes</CardTitle>
          <CardDescription>{promos.length === 0 ? "No codes yet." : `${promos.length} code${promos.length === 1 ? "" : "s"}.`}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {promos.map((p) => (
            <details key={p.id} className="rounded-(--card-radius) border border-border p-4">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                <span className="font-mono font-semibold">{p.code}</span>
                <span>{summary(p)}</span>
                <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "Active" : "Off"}</Badge>
                <span className="text-text-muted">
                  Used {p.redemptions}
                  {p.maxRedemptions ? ` of ${p.maxRedemptions}` : ""} time{p.redemptions === 1 ? "" : "s"}
                </span>
                {p.validUntil ? <span className="text-text-muted">Ends {dateFormat.format(p.validUntil)}</span> : null}
              </summary>
              <div className="mt-4">
                <PromoForm products={products} promo={p} submit="Save changes" />
              </div>
            </details>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function PromoForm({ products, promo, submit }: { products: { slug: string; name: string }[]; promo?: PromoView; submit: string }) {
  return (
    <ActionForm action={savePromoAction} submit={submit} pending="Saving">
      {promo ? <input type="hidden" name="id" value={promo.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="code" label="Code" hint="Letters, numbers, dashes. Not case sensitive." defaultValue={promo?.code} readOnly={Boolean(promo)} />
        <TextField name="description" label="Note for you" defaultValue={promo?.description} />
        <SelectField
          name="discountType"
          label="Discount"
          defaultValue={promo?.discountType ?? "percent"}
          options={[
            { value: "percent", label: "A percentage off" },
            { value: "amount", label: "A fixed amount off" },
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField name="percent" label="Percent" inputMode="numeric" defaultValue={promo?.percentBp ? promo.percentBp / 100 : ""} />
          <TextField name="amount" label="Amount (rupees)" inputMode="decimal" defaultValue={promo?.amountPaise ? promo.amountPaise / 100 : ""} />
        </div>
        <TextField name="validFrom" label="Starts" type="date" defaultValue={dateInput(promo?.validFrom ?? null)} />
        <TextField name="validUntil" label="Ends" type="date" defaultValue={dateInput(promo?.validUntil ?? null)} />
        <TextField name="maxRedemptions" label="Most times it can be used" hint="Across all restaurants. Empty means no limit." inputMode="numeric" defaultValue={promo?.maxRedemptions ?? ""} />
        <TextField name="perOrgLimit" label="Times one restaurant can use it" inputMode="numeric" defaultValue={promo?.perOrgLimit ?? 1} />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Applies to</legend>
        <p className="text-sm text-text-muted">Tick none to apply to everything.</p>
        <div className="flex flex-wrap gap-4">
          {products.map((p) => (
            <label key={p.slug} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="productSlugs" value={p.slug} defaultChecked={promo?.productSlugs.includes(p.slug) ?? false} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <SwitchField name="firstPaymentOnly" label="First payment only" description="Only a restaurant that has not paid before can use it." defaultChecked={promo?.firstPaymentOnly ?? false} />
        <SwitchField name="active" label="Active" description="Off stops it working straight away." defaultChecked={promo?.active ?? true} />
      </div>
      <TextAreaField name="reason" label="Why are you saving this?" hint={REASON_HINT} rows={2} />
    </ActionForm>
  );
}
