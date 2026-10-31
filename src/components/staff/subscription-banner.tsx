import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { formatInZone } from "@/lib/time";
import type { SubscriptionBannerView } from "@/modules/subscriptions";

const BILLING = "/app/settings/subscription";

/**
 * The subscription notice at the top of the staff app (UX_8.2). It shows for Admins only, and only when there is something to
 * do: a trial ending within a week, the payment deadline, or restricted mode. It states the real deadline and never describes the
 * payment window as a free extra.
 */
export function SubscriptionBanner({ view }: { view: SubscriptionBannerView | null }) {
  if (!view) return null;
  const link = (label: string) => (
    <Link href={BILLING} className="font-medium underline underline-offset-4">
      {label}
    </Link>
  );

  if (view.mode === "restricted") {
    return (
      <Alert tone="danger" className="mb-4 print:hidden" title="New orders are paused">
        The payment time for an outlet has ended. Open tables can still be billed and closed, and your records are safe. {link("Renew now")}
      </Alert>
    );
  }
  if (view.mode === "grace" && view.at) {
    return (
      <Alert tone="warning" className="mb-4 print:hidden" title="Your subscription has expired">
        Please pay by {formatInZone(view.at, undefined, { dateStyle: "medium", timeStyle: "short" })} to avoid interruption to
        your restaurant. {link("Renew now")}
      </Alert>
    );
  }
  if (view.mode === "full" && view.at && view.daysLeft !== null && view.daysLeft <= 7) {
    const when = formatInZone(view.at, undefined, { dateStyle: "medium", timeStyle: "short" });
    return (
      <Alert tone="info" className="mb-4 print:hidden">
        {view.inTrial ? `Your free trial ends ${when}. ` : `Your subscription is paid until ${when}. `}
        {link(view.inTrial ? "Choose how to pay" : "Renew")}
      </Alert>
    );
  }
  return null;
}
