import Link from "next/link";
import { CalendarClock, CircleAlert, CircleCheck, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { PlanSummary, PlanTone } from "@/modules/subscriptions";

const STRIPE: Record<PlanTone, string> = {
  info: "border-l-info",
  success: "border-l-success",
  warning: "border-l-warning",
  danger: "border-l-danger",
  neutral: "border-l-border-strong",
};

const BADGE_TONE: Record<PlanTone, "primary" | "success" | "warning" | "danger" | "neutral"> = {
  info: "primary",
  success: "success",
  warning: "warning",
  danger: "danger",
  neutral: "neutral",
};

function ToneIcon({ tone }: { tone: PlanTone }) {
  const cls = "size-6 shrink-0";
  if (tone === "danger" || tone === "warning") return <CircleAlert className={cn(cls, tone === "danger" ? "text-danger" : "text-text")} aria-hidden="true" />;
  if (tone === "success") return <CircleCheck className={cn(cls, "text-success")} aria-hidden="true" />;
  if (tone === "info") return <Sparkles className={cn(cls, "text-primary")} aria-hidden="true" />;
  return <CalendarClock className={cn(cls, "text-text-muted")} aria-hidden="true" />;
}

/** A bar for how much of the free trial is used. Decorative: the title already says the days left. */
function TrialBar({ used }: { used: number }) {
  const pct = Math.round(used * 100);
  return (
    <div
      role="progressbar"
      aria-label="Free trial used"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="h-2 w-full max-w-md overflow-hidden rounded-full bg-surface-sunken"
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(pct, 3)}%` }} />
    </div>
  );
}

/**
 * The first thing on the plan page: one card that says where the restaurant stands, until when, and what to do. Words come
 * from `summarisePlan`, so they follow the same dates the access rules use.
 */
export function PlanStatus({
  summary,
  canPay,
  payHref = "#pay",
}: {
  summary: PlanSummary;
  canPay: boolean;
  payHref?: string;
}) {
  return (
    <section
      aria-labelledby="plan-status-h"
      className={cn(
        "flex flex-col gap-5 rounded-(--card-radius) border border-l-4 border-border bg-surface p-5 shadow-sm sm:p-6",
        STRIPE[summary.tone],
      )}
    >
      <div className="flex items-start gap-3">
        <ToneIcon tone={summary.tone} />
        <div className="flex min-w-0 flex-col gap-2">
          <Badge tone={BADGE_TONE[summary.tone]} className="self-start">
            {summary.badge}
          </Badge>
          <h2 id="plan-status-h" className="font-display text-2xl font-bold text-balance sm:text-3xl">
            {summary.title}
          </h2>
          <p className="max-w-prose text-text-muted">{summary.detail}</p>
        </div>
      </div>
      {summary.trialProgress !== null ? <TrialBar used={summary.trialProgress} /> : null}
      <div className="flex flex-wrap items-center gap-3">
        {canPay ? (
          <Button asChild size="lg">
            <Link href={payHref}>{summary.cta}</Link>
          </Button>
        ) : (
          <p className="text-text-muted">Only the owner can pay. Ask them to open this page.</p>
        )}
      </div>
    </section>
  );
}

/** What happens next, in order. A short list of steps, so it reads as a timeline and not as small print. */
export function PlanNext({ steps }: { steps: PlanSummary["next"] }) {
  return (
    <section aria-labelledby="plan-next-h" className="flex flex-col gap-3">
      <h2 id="plan-next-h" className="text-xl font-semibold">
        What happens next
      </h2>
      <ol className="grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-(--card-radius) border border-border bg-surface p-4">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-sm font-semibold text-primary">
              <span className="sr-only">Step </span>
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="font-medium">{s.title}</span>
              <span className="text-text-muted">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * A calm card for the overview while the free trial is running with plenty of time left. It says what the person has and
 * where the plan screen is, so nobody has to hunt for it. Closer to the end, the banner at the top of every screen takes over.
 */
export function TrialWelcome({ daysLeft, endsAt }: { daysLeft: number; endsAt: string }) {
  return (
    <section
      aria-labelledby="trial-welcome-h"
      className="flex flex-wrap items-center justify-between gap-4 rounded-(--card-radius) border border-border bg-primary-soft p-4 sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <Sparkles className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <h2 id="trial-welcome-h" className="text-lg font-semibold">
            You are on a free trial: {daysLeft} {daysLeft === 1 ? "day" : "days"} left
          </h2>
          <p className="max-w-prose text-text-muted">
            Everything is switched on until {endsAt}, and nothing is charged. See what happens next and how to pay whenever you are
            ready.
          </p>
        </div>
      </div>
      <Button asChild variant="outline">
        <Link href="/app/plan">See your plan</Link>
      </Button>
    </section>
  );
}
