import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { RevealPhone } from "@/components/staff/reveal-phone";
import { isAppError } from "@/lib/errors";
import { formatInZone } from "@/lib/time";
import { can, requireTenantContext } from "@/modules/access";
import { getCustomer } from "@/modules/crm";
import { planLacks, UpgradeNotice } from "../../../module-gate";
import { adjustPointsAction, revealPhoneAction, setConsentAction, updateCustomerAction } from "../actions";

export const metadata: Metadata = { title: "Guest" };
export const dynamic = "force-dynamic";

const PURPOSES = [
  ["marketing_sms", "Text messages about offers"],
  ["marketing_whatsapp", "WhatsApp messages about offers"],
  ["marketing_email", "Emails about offers"],
  ["loyalty", "Earning points"],
  ["receipt_whatsapp", "Receipts by WhatsApp"],
] as const;

const REASON: Record<string, string> = {
  order_earned: "Earned on a bill",
  reward_redeemed: "Used on a bill",
  manual_adjustment: "Changed by hand",
  refund_reversed: "Taken back after a refund",
  bonus: "Bonus",
};

export default async function GuestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireTenantContext();
  if (!can(ctx, "customers.view")) return <NoAccess area="Guests" />;
  if (await planLacks(ctx, "crm")) return <UpgradeNotice what="Guests" addon="crm" />;
  const guest = await getCustomer(ctx, id).catch((e: unknown) => {
    if (isAppError(e) && e.code === "not_found") return null;
    throw e;
  });
  if (!guest) notFound();
  const canManage = can(ctx, "customers.manage");
  const canSee = can(ctx, "customers.view_full_phone");

  const consents = guest.consents;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={guest.name ?? "Guest"}
        actions={
          <Link href="/app/guests" className="text-primary underline underline-offset-4">
            All guests
          </Link>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Number</CardTitle>
          <CardDescription>The number is stored scrambled. Showing it is recorded in the activity log.</CardDescription>
        </CardHeader>
        <CardContent>
          {canSee ? <RevealPhone customerId={guest.id} masked={guest.maskedPhone} action={revealPhoneAction} /> : <span className="font-mono text-lg">{guest.maskedPhone}</span>}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Visits</CardDescription>
            <CardTitle className="text-2xl">{guest.visitCount ?? "Not shown"}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Spent in total</CardDescription>
            <CardTitle className="text-2xl">
              {guest.totalSpendPaise === null ? "Not shown" : <MoneyText paise={guest.totalSpendPaise} />}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Points</CardDescription>
            <CardTitle className="text-2xl">{guest.loyaltyBalance}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {consents ? (
        <Card>
          <CardHeader>
            <CardTitle>What the guest agreed to</CardTitle>
            <CardDescription>Consent is explicit and can be taken back at any time.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y divide-border">
            {PURPOSES.map(([purpose, label]) => (
              <div key={purpose} className="flex items-center justify-between gap-3 py-3">
                <span>
                  {label} {consents[purpose] ? <Badge tone="success">Yes</Badge> : <Badge>No</Badge>}
                </span>
                {canManage ? (
                  <ActionForm action={setConsentAction} submit={consents[purpose] ? "Take back" : "Record yes"} pending="Saving" submitVariant="outline">
                    <input type="hidden" name="customerId" value={guest.id} />
                    <input type="hidden" name="purpose" value={purpose} />
                    <input type="hidden" name="granted" value={consents[purpose] ? "no" : "yes"} />
                  </ActionForm>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {canManage ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm action={updateCustomerAction} submit="Save" pending="Saving">
                <input type="hidden" name="customerId" value={guest.id} />
                <TextField name="name" label="Name" defaultValue={guest.name ?? ""} />
                <TextField name="notes" label="Notes" defaultValue={guest.notes ?? ""} />
              </ActionForm>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Change points by hand</CardTitle>
              <CardDescription>Use a minus sign to take points away. Say why.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={adjustPointsAction} submit="Change points" pending="Saving">
                <input type="hidden" name="customerId" value={guest.id} />
                <TextField name="points" label="Points" type="number" step="1" required />
                <TextField name="reason" label="Why" required />
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Points history</CardTitle>
        </CardHeader>
        <CardContent>
          {guest.ledger.length === 0 ? (
            <p className="text-text-muted">No points yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {guest.ledger.map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <span>
                    {REASON[l.reason] ?? l.reason}
                    {l.note ? <span className="text-text-muted"> · {l.note}</span> : null}
                    <span className="text-text-muted"> · {formatInZone(l.createdAt)}</span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {l.pointsChange > 0 ? "+" : ""}
                    {l.pointsChange}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
