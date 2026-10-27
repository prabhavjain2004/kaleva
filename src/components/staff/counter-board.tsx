"use client";

import * as React from "react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Hand, UtensilsCrossed } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConnectionBanner } from "@/components/shared/connection-banner";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { EmptyState } from "@/components/shared/state-panels";
import { useConnectionState } from "@/components/shared/use-connection-state";
import { IDLE, type ActionState } from "@/lib/http/action";
import { formatInr } from "@/lib/money";
import type { CounterBoardView, CounterCardView } from "@/modules/orders/client";
import {
  markCounterCollectedAction,
  markCounterReadyAction,
} from "@/app/(staff)/app/(shell)/counter/actions";

const POLL_MS = 5000;

function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

/**
 * The counter board (counter-service.md D6). Two lists and one button on each card: **Ready** on an order being made, **Collected**
 * on an order waiting to be handed over. The token is the biggest thing on the card, because it is what the guest is called by.
 * The screen refreshes itself every few seconds while it is showing.
 */
export function CounterBoard({ initial }: { initial: CounterBoardView }) {
  const router = useRouter();
  const connection = useConnectionState();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [router]);

  async function run(
    card: CounterCardView,
    action: (previous: ActionState, formData: FormData) => Promise<ActionState>,
  ) {
    if (busyId) return;
    setBusyId(card.orderId);
    setError(null);
    const fd = new FormData();
    fd.set("orderId", card.orderId);
    try {
      const result = await action(IDLE, fd);
      if (result.status === "error") setError(result.message);
      router.refresh();
    } catch {
      setError("That did not go through. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  const empty = initial.making.length === 0 && initial.ready.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <ConnectionBanner state={connection} onRetry={() => router.refresh()} />
      {error ? (
        <Alert tone="danger" aria-live="assertive">
          {error}
        </Alert>
      ) : null}
      {empty ? (
        <Card>
          <EmptyState
            icon={UtensilsCrossed}
            title="No orders right now"
            body="New orders from the Counter QR code and the ones you take yourself show up here with a token."
          />
        </Card>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <Column
          title="Making"
          count={initial.making.length}
          empty="Nothing is being made."
          tone="preparing"
        >
          {initial.making.map((card) => (
            <OrderCard
              key={card.orderId}
              card={card}
              now={now}
              busy={busyId === card.orderId}
              disabled={busyId !== null}
              label="Ready"
              icon={<Check aria-hidden="true" />}
              onTap={() => void run(card, markCounterReadyAction)}
            />
          ))}
        </Column>
        <Column
          title="Ready"
          count={initial.ready.length}
          empty="Nothing is waiting to be collected."
          tone="ready"
        >
          {initial.ready.map((card) => (
            <OrderCard
              key={card.orderId}
              card={card}
              now={now}
              busy={busyId === card.orderId}
              disabled={busyId !== null}
              label="Collected"
              icon={<Hand aria-hidden="true" />}
              onTap={() => void run(card, markCounterCollectedAction)}
            />
          ))}
        </Column>
      </div>
    </div>
  );
}

function Column({
  title,
  count,
  empty,
  tone,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  tone: "preparing" | "ready";
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <span
          aria-hidden="true"
          className={tone === "ready" ? "size-3 rounded-full bg-state-ready" : "size-3 rounded-full bg-state-preparing"}
        />
        {title}
        <span className="text-text-muted">({count})</span>
      </h2>
      {count === 0 ? <p className="text-text-muted">{empty}</p> : <ul className="flex flex-col gap-3">{children}</ul>}
    </section>
  );
}

function OrderCard({
  card,
  now,
  busy,
  disabled,
  label,
  icon,
  onTap,
}: {
  card: CounterCardView;
  now: number;
  busy: boolean;
  disabled: boolean;
  label: string;
  icon: React.ReactNode;
  onTap: () => void;
}) {
  const waiting = minutesSince(card.placedAt, now);
  return (
    <li className="flex flex-col gap-3 rounded-(--card-radius) border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-sm text-text-muted">Token</span>
          <span className="font-mono text-6xl leading-none font-bold tracking-tight">{card.token}</span>
        </div>
        <div className="flex min-w-0 flex-col items-end text-right">
          {card.guestName ? <span className="max-w-40 truncate text-lg font-medium">{card.guestName}</span> : null}
          <span className="text-sm text-text-muted">
            {card.kind === "takeaway" ? "Takeaway" : "Walk-up"} · {waiting < 1 ? "just now" : `${waiting} min`}
          </span>
          {card.isTest ? <span className="text-sm font-medium text-warning">Test order</span> : null}
        </div>
      </div>
      <ul className="flex flex-col gap-1">
        {card.lines.map((line, index) => (
          <li key={index} className="flex items-start gap-2">
            <DietaryMark kind={line.dietaryMark} className="mt-1" />
            <span className="min-w-0">
              <span className="font-medium">
                {line.quantity} × {line.itemName}
              </span>
              {line.variantName && line.variantName !== "Regular" ? (
                <span className="text-text-muted"> · {line.variantName}</span>
              ) : null}
              {line.modifiers.length > 0 ? (
                <span className="block text-sm text-text-muted">{line.modifiers.map((m) => m.name).join(", ")}</span>
              ) : null}
              {line.note ? <span className="block text-sm text-text-muted">Note: {line.note}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <span className="text-lg font-semibold">{formatInr(card.totalPaise, { trimZeroDecimals: true })}</span>
        <Button size="lg" onClick={onTap} disabled={disabled} aria-busy={busy}>
          {icon}
          {busy ? "Saving" : label}
        </Button>
      </div>
    </li>
  );
}
