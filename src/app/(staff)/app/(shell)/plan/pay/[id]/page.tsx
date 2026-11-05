import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { NoAccess } from "@/components/shared/page";
import { RazorpayCheckout } from "@/components/staff/razorpay-checkout";
import { requireTenantContext } from "@/modules/access";
import { getUser } from "@/modules/identity";
import { AppError } from "@/lib/errors";
import { getCheckoutSession, type CheckoutSessionView } from "@/modules/subscriptions";

export const metadata: Metadata = { title: "Pay for your plan" };
export const dynamic = "force-dynamic";

/**
 * The pay page for one payment (UX_8.2): opens Razorpay's checkout for an order the server already made. Only the owner of the
 * restaurant the payment belongs to can open it. A payment that is already paid sends the owner back to their plan.
 */
export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="paying for the plan" />;

  let session: CheckoutSessionView;
  try {
    session = await getCheckoutSession(ctx, id);
  } catch (error) {
    if (error instanceof AppError && error.code === "forbidden") return <NoAccess area="paying for the plan" />;
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
  if (session.state === "paid") redirect("/app/plan?confirming=1");

  const user = await getUser(ctx.userId);
  return (
    <RazorpayCheckout
      keyId={session.keyId}
      target={{ kind: "order", orderId: session.orderId, amountPaise: session.amountPaise }}
      title="Pay for your plan"
      description={session.description}
      prefill={{ name: user?.name ?? "", email: user?.email ?? "" }}
      doneHref="/app/plan?confirming=1"
      backHref="/app/plan"
    />
  );
}
