import type { Metadata } from "next";
import { Receipt } from "lucide-react";
import { PayPanel } from "@/components/public/pay-panel";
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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main id="content" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-4 py-8">
      {children}
    </main>
  );
}

export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getPayPage(token);

  if (!view || view.status === "unavailable") {
    return (
      <Shell>
        <Receipt className="size-10 text-text-muted" aria-hidden="true" />
        <h1 className="text-2xl font-semibold">This payment link is unavailable.</h1>
        <p className="text-text-muted">The link may have expired. Please ask the staff for a new one.</p>
      </Shell>
    );
  }
  if (view.status === "paid") {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">This bill is paid. Thank you.</h1>
        <p className="text-text-muted">
          {view.restaurant}, {view.table}.
        </p>
      </Shell>
    );
  }
  if (!view.online) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">Please pay at the counter.</h1>
        <p className="text-text-muted">Online payment is not available at {view.restaurant} right now.</p>
      </Shell>
    );
  }
  return (
    <Shell>
      <header>
        <p className="text-text-muted">
          {view.restaurant}, {view.table}
        </p>
        <h1 className="text-3xl font-semibold">Pay your bill</h1>
      </header>
      <section aria-label="Amount due" className="rounded-(--card-radius) border border-border bg-surface p-4">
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
    </Shell>
  );
}
