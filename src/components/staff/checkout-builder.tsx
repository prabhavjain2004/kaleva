"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";
import type { QuoteView } from "@/modules/subscriptions";
import { formatPaise } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { durationLabel } from "@/modules/subscriptions/client";
import {
  quoteCheckoutAction,
  startAutopayAction,
  startCheckoutAction,
} from "@/app/(staff)/app/(shell)/settings/subscription/actions";

export type CheckoutOutlet = {
  branchId: string;
  name: string;
  /** For example "Active until 4 Dec 2026" or "Payment due by 5 Dec, 4:30 pm". */
  status: string;
  needsPayment: boolean;
};

export type CheckoutProps = {
  coreSlug: string;
  coreName: string;
  outlets: CheckoutOutlet[];
  addons: { slug: string; name: string }[];
  /** Lengths on sale for the core subscription, with the price per outlet. */
  durations: { durationDays: number; pricePaise: number }[];
  /** Whether the person can pay (the owner) and whether the provider is ready. */
  canPay: boolean;
  providerReady: boolean;
  /** Whether the provider can charge on a schedule. Only then is "Pay automatically" offered. */
  autopayAvailable: boolean;
  /** Autopay is already on for this restaurant. Setting it up again is not offered: the owner stops it first to change what it covers. */
  autopayLive?: boolean;
  /** A fresh random value per page load, made on the server. Each attempt adds a number to it. */
  keySeed: string;
};

/**
 * Pay or renew (UX_8.2). The owner ticks outlets and add-ons, picks how many days, optionally enters a promo code, sees the
 * original price, the discount and what is left to pay, and only then pays. The price shown is worked out on the server. The
 * plan becomes active only when the payment provider confirms, never when this page is reopened.
 */
export function CheckoutBuilder(props: CheckoutProps) {
  const [quote, quoteAction, quoting] = useActionState<ActionState<QuoteView>, FormData>(quoteCheckoutAction, IDLE as ActionState<QuoteView>);
  const [payState, payAction, paying] = useActionState(startCheckoutAction, IDLE);
  const [autoState, autoAction, startingAuto] = useActionState(startAutopayAction, IDLE);
  // Autopay is the first choice and the one selected, when the provider can do it. The owner still approves it in the payment window.
  const autopayOffered = props.autopayAvailable && !props.autopayLive;
  const [mode, setMode] = useState<"once" | "autopay">(autopayOffered ? "autopay" : "once");
  const [attempt, setAttempt] = useState(0);
  const [seen, setSeen] = useState(payState);
  const [days, setDays] = useState(String(props.durations.find((d) => d.durationDays === 30)?.durationDays ?? props.durations[0]?.durationDays ?? 30));

  // A new key after every result: a double click replays the same payment, a new attempt after an error starts a new one.
  if (payState !== seen) {
    setSeen(payState);
    setAttempt((n) => n + 1);
  }
  const key = `${props.keySeed}-${attempt}`;

  const data = quote.status === "ok" ? quote.data : undefined;
  const autopay = autopayOffered && mode === "autopay";
  const AUTOPAY_DAYS = 30;

  if (props.durations.length === 0) {
    return <p className="text-sm text-text-muted">Payment options are not set up yet. Please contact Kaleva.</p>;
  }

  return (
    <form className="flex flex-col gap-8" noValidate>
      <input type="hidden" name="idempotencyKey" value={key} />
      <input type="hidden" name="coreSlug" value={props.coreSlug} />

      {props.autopayAvailable && props.autopayLive ? (
        <p className="rounded-(--card-radius) border border-border bg-surface-muted p-4 text-text-muted">
          Autopay is on, so you do not need to pay. To change what it covers, stop autopay above and set it up again. You can still pay
          once below for extra days.
        </p>
      ) : null}

      {autopayOffered ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-lg font-semibold">How would you like to pay?</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { value: "autopay", title: "Pay automatically", body: "We charge every 30 days from your UPI or card. Stop any time." },
                { value: "once", title: "Pay once", body: "Pay for the days you choose. Nothing is charged again until you pay again." },
              ] as const
            ).map((o) => (
              <div key={o.value} className="relative">
                <input
                  id={`mode-${o.value}`}
                  type="radio"
                  name="payMode"
                  value={o.value}
                  checked={mode === o.value}
                  onChange={() => {
                    setMode(o.value);
                    if (o.value === "autopay") setDays(String(AUTOPAY_DAYS));
                  }}
                  className="peer sr-only"
                />
                <label
                  htmlFor={`mode-${o.value}`}
                  className="flex min-h-11 cursor-pointer flex-col gap-0.5 rounded-(--card-radius) border border-border bg-surface p-4 peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:ring-2 peer-focus-visible:ring-primary"
                >
                  <span className="font-medium">{o.title}</span>
                  <span className="text-text-muted">{o.body}</span>
                </label>
              </div>
            ))}
          </div>
        </fieldset>
      ) : null}

      <fieldset className="flex flex-col gap-3">
        <Step number={1} title="Which outlets are you paying for?" legend />
        {props.outlets.map((o) => (
          <div key={o.branchId} className="rounded-(--card-radius) border border-border bg-surface p-4">
            <label className="flex items-start gap-3">
              <input type="checkbox" name="outlet" value={o.branchId} defaultChecked={o.needsPayment} className="mt-1 size-5" />
              <span className="flex flex-col">
                <span className="font-medium">
                  {o.name}: {props.coreName}
                </span>
                <span className="text-text-muted">{o.status}</span>
              </span>
            </label>
            {props.addons.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-3 pl-8">
                {props.addons.map((a) => (
                  <label key={a.slug} className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" name="addon" value={`${o.branchId}|${a.slug}`} className="size-5" />
                    Add {a.name}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <Step
          number={2}
          title="How long?"
          legend
          hint={
            autopay
              ? "Autopay charges for 30 days each time."
              : "Counted in exact 24-hour days from now, or from when your current time ends if that is later."
          }
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {props.durations
            .filter((d) => !autopay || d.durationDays === AUTOPAY_DAYS)
            .map((d) => {
            const id = `days-${d.durationDays}`;
            return (
              <div key={d.durationDays} className="relative">
                <input
                  id={id}
                  type="radio"
                  name="durationDays"
                  value={d.durationDays}
                  checked={days === String(d.durationDays)}
                  onChange={(e) => setDays(e.target.value)}
                  className="peer sr-only"
                />
                <label
                  htmlFor={id}
                  className="flex min-h-11 cursor-pointer flex-col gap-0.5 rounded-(--card-radius) border border-border bg-surface p-4 peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:ring-2 peer-focus-visible:ring-primary"
                >
                  <span className="font-medium">{durationLabel(d.durationDays)}</span>
                  <span className="font-display text-xl font-bold tabular">{formatPaise(d.pricePaise, { trimZeroDecimals: true })}</span>
                  <span className="text-sm text-text-muted">per outlet</span>
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-4">
        <Step number={3} title={autopay ? "Set up autopay" : "Check the price and pay"} />
        {autopay ? (
          <div className="rounded-(--card-radius) border border-border bg-surface-muted p-4 text-text-muted">
            <p>
              Each time, we charge the full 30-day price of every outlet and product you chose above. The first charge is when your current
              free time or paid time ends, so you never pay twice for the same days. You approve it once in the next window, and you can stop
              autopay at any time from this page.
            </p>
            <p className="mt-2">Promo codes work with one-time payments only.</p>
          </div>
        ) : (
          <Field label="Promo code" htmlFor="promoCode" hint="Optional. A promo code applies to this payment only.">
            <Input id="promoCode" name="promoCode" autoComplete="off" autoCapitalize="characters" maxLength={40} className="sm:max-w-xs" />
          </Field>
        )}

        <FormMessage state={autopay ? autoState : quote} />
        {!autopay && data ? (
          <div className="rounded-(--card-radius) border border-border bg-surface-muted p-4" aria-live="polite">
            <ul className="flex flex-col gap-2">
              {data.lines.map((l) => (
                <li key={`${l.branchId}-${l.productSlug}`} className="flex flex-wrap justify-between gap-2">
                  <span>
                    {l.branchName}: {l.productName}, {durationLabel(l.days)}
                    {l.aligned ? <span className="text-text-muted"> (until your main subscription ends)</span> : null}
                    <span className="block text-text-muted">
                      Paid until {formatInZone(l.newPaidThrough, undefined, { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </span>
                  <span className="font-mono tabular">{formatPaise(l.listPricePaise)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 flex flex-col gap-1 border-t border-border pt-3">
              <div className="flex justify-between">
                <dt className="text-text-muted">Price</dt>
                <dd className="font-mono tabular">{formatPaise(data.listTotalPaise)}</dd>
              </div>
              {data.discountPaise > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-text-muted">Promo code {data.promo?.code}</dt>
                  <dd className="font-mono tabular">-{formatPaise(data.discountPaise)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between text-lg font-semibold">
                <dt>To pay</dt>
                <dd className="font-mono tabular">{formatPaise(data.totalPaise)}</dd>
              </div>
            </dl>
            {data.promo && !data.promo.ok ? <p className="mt-2 text-danger">{data.promo.message}</p> : null}
          </div>
        ) : null}

        {autopay ? null : <FormMessage state={payState} />}
        {!props.canPay ? (
          <p className="text-text-muted">Only the owner can pay. Ask them to open this page.</p>
        ) : !props.providerReady ? (
          <p className="text-text-muted">Online payment is not available yet. Please contact Kaleva to renew.</p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          {autopay ? (
            <Button type="submit" formAction={autoAction} disabled={!props.canPay || !props.providerReady || startingAuto}>
              {startingAuto ? "Setting up autopay" : "Set up autopay"}
            </Button>
          ) : (
            <>
              <Button type="submit" variant="outline" formAction={quoteAction} disabled={quoting}>
                {quoting ? "Working out the price" : "See the price"}
              </Button>
              <Button type="submit" formAction={payAction} disabled={!props.canPay || !props.providerReady || paying}>
                {paying ? "Starting payment" : "Pay"}
              </Button>
            </>
          )}
        </div>
      </div>
    </form>
  );
}

/** A numbered step heading. The steps are a real sequence, so the numbers carry meaning. */
function Step({ number, title, hint, legend = false }: { number: number; title: string; hint?: string; legend?: boolean }) {
  const content = (
    <span className="flex items-start gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-sm font-semibold text-primary">
        <span className="sr-only">Step </span>
        {number}
      </span>
      <span className="flex flex-col">
        <span className="text-lg font-semibold">{title}</span>
        {hint ? <span className="text-text-muted">{hint}</span> : null}
      </span>
    </span>
  );
  return legend ? <legend className="mb-1 w-full">{content}</legend> : <div>{content}</div>;
}
