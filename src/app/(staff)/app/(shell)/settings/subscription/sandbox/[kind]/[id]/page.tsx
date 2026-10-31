import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/shared/action-form";
import { devUiEnabled } from "@/lib/flags";
import { isUuid } from "@/lib/id";
import { requireTenantContext } from "@/modules/access";
import { simulateProviderAction } from "../../../actions";

export const metadata: Metadata = { title: "Payment sandbox", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Stands in for the payment provider's own page while no provider is connected. It exists only in development and preview
 * deployments, and in production it does not exist at all. Choosing an outcome sends the same signed message a provider would,
 * so the real payment path is what gets tested.
 */
export default async function SandboxPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  if (!devUiEnabled(process.env)) notFound();
  await requireTenantContext();
  const { kind, id } = await params;
  if ((kind !== "payment" && kind !== "mandate") || !isUuid(id)) notFound();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{kind === "payment" ? "Payment sandbox" : "UPI AutoPay sandbox"}</CardTitle>
        <CardDescription>
          This page replaces the payment provider while none is connected. Nothing here moves real money.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        <ActionForm action={simulateProviderAction} submit={kind === "payment" ? "Pay successfully" : "Approve AutoPay"} pending="Working">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="outcome" value="success" />
        </ActionForm>
        <ActionForm action={simulateProviderAction} submit="Decline" pending="Working" submitVariant="outline">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="outcome" value="failure" />
        </ActionForm>
      </CardContent>
    </Card>
  );
}
