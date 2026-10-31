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

  if (props.durations.length === 0) {
    return <p className="text-sm text-text-muted">Payment options are not set up yet. Please contact Kaleva.</p>;
  }

  return (
    <form className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="idempotencyKey" value={key} />
      <input type="hidden" name="coreSlug" value={props.coreSlug} />

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Which outlets?</legend>
        {props.outlets.map((o) => (
          <div key={o.branchId} className="rounded-(--card-radius) border border-border p-3">
            <label className="flex items-start gap-3">
              <input type="checkbox" name="outlet" value={o.branchId} defaultChecked={o.needsPayment} className="mt-1" />
              <span className="flex flex-col">
                <span className="text-sm font-medium">
                  {o.name}: {props.coreName}
                </span>
                <span className="text-sm text-text-muted">{o.status}</span>
              </span>
            </label>
            {props.addons.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 pl-7">
                {props.addons.map((a) => (
                  <label key={a.slug} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="addon" value={`${o.branchId}|${a.slug}`} />
                    Add {a.name}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>

      <Field label="For how long?" htmlFor="durationDays" hint="Counted in exact 24-hour days from now, or from when your current time ends if that is later.">
        <select
          id="durationDays"
          name="durationDays"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="h-(--input-height) w-full min-w-0 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text"
        >
          {props.durations.map((d) => (
            <option key={d.durationDays} value={d.durationDays}>
              {durationLabel(d.durationDays)} ({formatPaise(d.pricePaise)} per outlet)
            </option>
          ))}
        </select>
      </Field>

      <Field label="Promo code" htmlFor="promoCode" hint="Optional.">
        <Input id="promoCode" name="promoCode" autoComplete="off" autoCapitalize="characters" maxLength={40} />
      </Field>

      <FormMessage state={quote} />
      {data ? (
        <div className="rounded-(--card-radius) border border-border bg-surface-muted p-4 text-sm" aria-live="polite">
          <ul className="flex flex-col gap-1.5">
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
            <div className="flex justify-between text-base font-semibold">
              <dt>To pay</dt>
              <dd className="font-mono tabular">{formatPaise(data.totalPaise)}</dd>
            </div>
          </dl>
          {data.promo && !data.promo.ok ? <p className="mt-2 text-danger">{data.promo.message}</p> : null}
          <p className="mt-2 text-text-muted">Prices include GST. A promo code applies to this payment only.</p>
        </div>
      ) : null}

      <FormMessage state={payState} />
      {!props.canPay ? (
        <p className="text-sm text-text-muted">Only the owner can pay. Ask them to open this page.</p>
      ) : !props.providerReady ? (
        <p className="text-sm text-text-muted">Online payment is not available yet. Please contact Kaleva to renew.</p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="outline" formAction={quoteAction} disabled={quoting}>
          {quoting ? "Working out the price" : "See the price"}
        </Button>
        <Button type="submit" formAction={payAction} disabled={!props.canPay || !props.providerReady || paying}>
          {paying ? "Starting payment" : "Pay"}
        </Button>
      </div>
    </form>
  );
}
