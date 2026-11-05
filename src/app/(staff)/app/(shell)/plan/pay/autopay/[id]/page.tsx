import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { NoAccess } from "@/components/shared/page";
import { RazorpayCheckout } from "@/components/staff/razorpay-checkout";
import { requireTenantContext } from "@/modules/access";
import { getUser } from "@/modules/identity";
import { AppError } from "@/lib/errors";
import { getAutopayCheckoutSession, type AutopaySessionView } from "@/modules/subscriptions";

export const metadata: Metadata = { title: "Set up autopay" };
export const dynamic = "force-dynamic";

/**
 * The approval page for autopay (UX_8.2): opens Razorpay's window so the owner can approve charging their UPI or card every 30
 * days. Only the owner of the restaurant it belongs to can open it. One already approved sends the owner back to their plan.
 */
export default async function AutopayPayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="setting up autopay" />;

  let session: AutopaySessionView;
  try {
    session = await getAutopayCheckoutSession(ctx, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "forbidden") return <NoAccess area="setting up autopay" />;
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
  if (session.state === "done") redirect("/app/plan?confirming=autopay");

  const user = await getUser(ctx.userId);
  return (
    <RazorpayCheckout
      keyId={session.keyId}
      target={{ kind: "subscription", subscriptionId: session.subscriptionId, amountPaise: session.amountPaise }}
      title="Set up autopay"
      description={session.description}
      prefill={{ name: user?.name ?? "", email: user?.email ?? "" }}
      doneHref="/app/plan?confirming=autopay"
      backHref="/app/plan"
    />
  );
}
