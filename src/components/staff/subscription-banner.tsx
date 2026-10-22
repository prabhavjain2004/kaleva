import Link from "next/link";
import { AlertCircle, AlertTriangle, Clock, Info } from "lucide-react";
import type { SubscriptionView } from "@/modules/subscriptions/types";
import { formatInZone } from "@/lib/time";

export function SubscriptionBanner({ sub }: { sub: SubscriptionView | null }) {
  if (!sub) return null;

  if (sub.status === "suspended") {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 border-b border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-400 sm:text-sm"
      >
        <div className="flex items-center gap-2">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Account Paused:</strong> Open tables can still be billed and closed. Update
            billing to take new orders.
          </span>
        </div>
        <Link
          href="/app/settings/subscription"
          className="shrink-0 font-medium underline hover:text-red-700 dark:hover:text-red-300"
        >
          Fix billing &rarr;
        </Link>
      </div>
    );
  }

  if (sub.status === "grace") {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-400 sm:text-sm"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Payment Grace Period:</strong> Service will pause soon. Update your payment
            method to avoid disruption.
          </span>
        </div>
        <Link
          href="/app/settings/subscription"
          className="shrink-0 font-medium underline hover:text-amber-800 dark:hover:text-amber-300"
        >
          Update billing &rarr;
        </Link>
      </div>
    );
  }

  if (sub.status === "past_due") {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-400 sm:text-sm"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>
            Your last payment did not go through. Please update your payment method.
          </span>
        </div>
        <Link
          href="/app/settings/subscription"
          className="shrink-0 font-medium underline hover:text-amber-800 dark:hover:text-amber-300"
        >
          Update billing &rarr;
        </Link>
      </div>
    );
  }

  if (sub.status === "trial" && sub.trialEndsAt) {
    const formattedDate = formatInZone(sub.trialEndsAt, undefined, { dateStyle: "medium" });
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-3 border-b border-border bg-surface-muted px-4 py-2 text-xs text-text-muted sm:text-sm"
      >
        <div className="flex items-center gap-2">
          <Clock className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <strong>Free Trial ({sub.planName}):</strong> Ends on {formattedDate}. Choose a plan to
            keep going.
          </span>
        </div>
        <Link
          href="/app/settings/subscription"
          className="shrink-0 font-medium text-primary underline hover:text-primary-hover"
        >
          Choose a plan &rarr;
        </Link>
      </div>
    );
  }

  return null;
}
