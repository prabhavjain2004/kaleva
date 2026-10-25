import type { Metadata } from "next";
import { Banknote, CheckCircle2, Receipt } from "lucide-react";
import { PayPanel } from "@/components/public/pay-panel";
import { PublicHero, StatusPage } from "@/components/shared/public-hero";
import { formatInr } from "@/lib/money";
import { getPayPage } from "@/modules/billing";
import { sandboxPaymentAction, startPaymentAction } from "./actions";

/** A private link: never indexed, never sent as a referrer (Tech_8.4.1). */
export const metadata: Metadata = {
  title: "Pay your bill",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getPayPage(token);

  if (!view || view.status === "unavailable") {
    return (
      <StatusPage icon={Receipt} title="This payment link is unavailable.">
        <p>The link may have expired. Please ask the staff for a new one.</p>
      </StatusPage>
    );
  }
  if (view.status === "paid") {
    return (
      <StatusPage icon={CheckCircle2} title="This bill is paid. Thank you.">
        <p>
          {view.restaurant}, {view.table}.
        </p>
      </StatusPage>
    );
  }
  if (!view.online) {
    return (
      <StatusPage icon={Banknote} title="Please pay at the counter.">
        <p>Online payment is not available at {view.restaurant} right now.</p>
      </StatusPage>
    );
  }
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-bg">
      <PublicHero overlap>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium tracking-wide uppercase opacity-90">
            {view.restaurant}, {view.table}
          </p>
          <h1 className="text-4xl leading-[1.1] font-semibold">Pay your bill</h1>
        </div>
      </PublicHero>
      <main id="content" className="relative z-10 -mt-8 flex flex-col gap-5 px-4 pb-8">
        <section
          aria-label="Amount due"
          className="rounded-2xl border border-border bg-surface p-5 shadow-float"
        >
          <p className="text-sm text-text-muted">Amount due</p>
          <p className="text-4xl font-semibold tabular-nums">{formatInr(view.duePaise)}</p>
        </section>
        <PayPanel
          token={token}
          amountLabel={formatInr(view.duePaise)}
          sandbox={view.sandbox}
          start={startPaymentAction}
          complete={sandboxPaymentAction}
        />
      </main>
    </div>
  );
}
