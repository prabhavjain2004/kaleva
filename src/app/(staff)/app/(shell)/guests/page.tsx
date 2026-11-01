import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionForm, SelectField, SwitchField, TextField } from "@/components/shared/action-form";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { formatInZone } from "@/lib/time";
import { can, requireTenantContext } from "@/modules/access";
import { getFeedbackSummary, getLoyaltyRules, getRetentionSummary, listCoupons, listCustomers } from "@/modules/crm";
import { resolveActiveOutlet } from "../../active-outlet";
import { planLacks, UpgradeNotice } from "../../module-gate";
import { createCouponAction, createCustomerAction, saveLoyaltyRulesAction, setCouponActiveAction } from "./actions";

export const metadata: Metadata = { title: "Guests" };
export const dynamic = "force-dynamic";

/** Guests (UX_9.4.1): names with masked numbers, consent as a visible chip, and marketing only to people who agreed. */
export default async function GuestsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "customers.view")) return <NoAccess area="Guests" />;
  if (await planLacks(ctx, "crm")) return <UpgradeNotice what="Guests" addon="crm" />;
  const { q } = await searchParams;
  const [guests, retention, rules, coupons, feedback] = await Promise.all([
    listCustomers(ctx, { search: q }),
    getRetentionSummary(ctx),
    getLoyaltyRules(ctx),
    listCoupons(ctx),
    getFeedbackSummary(ctx, active.id),
  ]);
  const canManage = can(ctx, "customers.manage");
  const admin = ctx.kind === "admin";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Guests"
        description="People you have added, with what they agreed to. Phone numbers are hidden unless you have been given access to see them."
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Guests</CardDescription>
            <CardTitle className="text-2xl">{retention.guests}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Came back (2+ visits)</CardDescription>
            <CardTitle className="text-2xl">{retention.repeatGuests}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Visited in 30 days</CardDescription>
            <CardTitle className="text-2xl">{retention.activeLast30Days}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Average per visit</CardDescription>
            <CardTitle className="text-2xl">
              <MoneyText paise={retention.averageSpendPaise} />
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All guests</CardTitle>
          <form action="/app/guests" className="flex items-end gap-3 pt-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Search by name or last 4 digits
              <input name="q" defaultValue={q} className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text" />
            </label>
            <button type="submit" className="min-h-11 rounded-(--button-radius) border border-border-strong px-4">
              Search
            </button>
          </form>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {guests.length === 0 ? (
            <p className="text-text-muted">No guests yet. Add one below, with the guest&apos;s consent.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead className="text-right">Visits</TableHead>
                  <TableHead className="text-right">Points</TableHead>
                  <TableHead>Last visit</TableHead>
                  <TableHead>Agreed to</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {guests.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell>
                      <Link href={`/app/guests/${g.id}`} className="font-medium text-primary underline underline-offset-4">
                        {g.name ?? "Guest"}
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono">{g.maskedPhone}</TableCell>
                    <TableCell className="text-right tabular-nums">{g.visitCount ?? "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{g.loyaltyBalance}</TableCell>
                    <TableCell>{g.visitCount === null ? "-" : g.lastVisitAt ? formatInZone(g.lastVisitAt, active.timezone, { dateStyle: "medium" }) : "Never"}</TableCell>
                    <TableCell className="flex flex-wrap gap-1">
                      {g.consents ? (
                        <>
                          {g.consents.marketing_sms ? <Badge tone="success">Messages</Badge> : <Badge>No messages</Badge>}
                          {g.consents.loyalty ? <Badge tone="success">Points</Badge> : null}
                        </>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Add a guest</CardTitle>
            <CardDescription>Only add someone who has said yes. A number is never matched to past visits on its own, because it has not been verified.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={createCustomerAction} submit="Add guest" pending="Adding">
              <TextField name="name" label="Name" required />
              <TextField name="phone" label="Mobile number" inputMode="tel" required />
              <TextField name="notes" label="Notes" />
              <SwitchField name="marketing_sms" label="Agreed to messages about offers" />
              <SwitchField name="loyalty" label="Agreed to earn points" />
              <SwitchField name="receipt_whatsapp" label="Agreed to receipts by WhatsApp" />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>How guests rated their visit</CardTitle>
          <CardDescription>
            {feedback.count === 0 ? "No ratings in the last 30 days." : `${feedback.average} out of 5, from ${feedback.count} ratings in the last 30 days.`}
          </CardDescription>
        </CardHeader>
        {feedback.recent.some((r) => r.comment) ? (
          <CardContent>
            <ul className="flex flex-col gap-2">
              {feedback.recent
                .filter((r) => r.comment)
                .slice(0, 5)
                .map((r, i) => (
                  <li key={i} className="rounded-(--card-radius) border border-border p-3">
                    <span className="font-medium">{r.rating} of 5</span>
                    <p>{r.comment}</p>
                  </li>
                ))}
            </ul>
          </CardContent>
        ) : null}
      </Card>

      {admin ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Loyalty points</CardTitle>
              <CardDescription>For example: give 1 point for every ₹100. Points are earned when you attach a paid bill to a guest who agreed.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={saveLoyaltyRulesAction} submit="Save rules" pending="Saving">
                <SwitchField name="enabled" label="Points are switched on" defaultChecked={rules.enabled} />
                <TextField name="pointsPerBlock" label="Points given" type="number" min="1" defaultValue={rules.pointsPerBlock} />
                <TextField name="block" label="For every (rupees spent)" inputMode="decimal" defaultValue={rules.blockPaise / 100} />
                <TextField name="pointValue" label="One point is worth (rupees)" inputMode="decimal" defaultValue={rules.pointValuePaise / 100} />
                <TextField name="minRedeemPoints" label="Least points to use at once" type="number" min="1" defaultValue={rules.minRedeemPoints} />
              </ActionForm>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Coupons</CardTitle>
              <CardDescription>Cashiers type the code on a bill. Limits are checked on the server.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <ul className="flex flex-col divide-y divide-border">
                {coupons.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-mono font-medium">{c.code}</span>{" "}
                      {c.type === "percent" ? `${c.value / 100}% off` : <MoneyText paise={c.value} />}
                      <span className="text-text-muted"> · used {c.usedCount}{c.maxUses ? ` of ${c.maxUses}` : ""}</span>
                    </span>
                    <ActionForm action={setCouponActiveAction} submit={c.active ? "Switch off" : "Switch on"} pending="Saving" submitVariant="outline">
                      <input type="hidden" name="couponId" value={c.id} />
                      <input type="hidden" name="active" value={c.active ? "no" : "yes"} />
                    </ActionForm>
                  </li>
                ))}
              </ul>
              <ActionForm action={createCouponAction} submit="Create coupon" pending="Creating">
                <TextField name="code" label="Code" hint="Letters, numbers and dashes, for example DIWALI10." required />
                <SelectField name="type" label="Gives" options={[{ value: "percent", label: "A percent off" }, { value: "amount", label: "A fixed amount off" }]} />
                <TextField name="value" label="Value (percent, or rupees)" inputMode="decimal" required />
                <TextField name="minBill" label="Smallest bill (rupees)" inputMode="decimal" />
                <TextField name="validFrom" label="From" type="date" />
                <TextField name="validTo" label="Until" type="date" />
                <TextField name="maxUses" label="Most times it can be used" type="number" min="1" />
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
