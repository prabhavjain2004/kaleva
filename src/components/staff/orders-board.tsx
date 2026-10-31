"use client";

import Link from "next/link";
import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, ChefHat, HelpCircle, Plus, Search, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConnectionBanner } from "@/components/shared/connection-banner";
import { useConnectionState } from "@/components/shared/use-connection-state";
import { DietaryMark, type DietaryKind } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { QtyStepper } from "@/components/shared/qty-stepper";
import { EmptyState } from "@/components/shared/state-panels";
import { IDLE, type ActionState } from "@/lib/http/action";
import { cn } from "@/lib/cn";
import { CANCELLATION_REASONS, type BoardOrderView } from "@/modules/orders/client";
import {
  cancelOrderAction,
  confirmAllOrdersAction,
  confirmOrderAction,
  declineOrderAction,
  editAndConfirmOrderAction,
  markOrderServedAction,
} from "@/app/(staff)/app/(shell)/orders/actions";
import { OrderCard } from "./order-card";
import {
  BOARD_TABS,
  BOARD_TAB_LABEL,
  SERVICE_FILTER_LABEL,
  countByTab,
  inTab,
  kitchenStarted,
  matchesQuery,
  matchesService,
  orderValuePaise,
  type BoardTab,
  type ServiceFilter,
} from "./orders-board-logic";

const DECLINE_REASONS = ["Item unavailable", "Kitchen closed", "Table problem", "Other"] as const;
const CLOCK_TICK_MS = 30_000;
const REFRESH_MS = 6_000;

const EMPTY_COPY: Record<BoardTab, { title: string; body: string }> = {
  active: {
    title: "Nothing open right now",
    body: "New orders from tables, the counter and takeaway appear here as they come in.",
  },
  waiting: {
    title: "Nothing waiting for you",
    body: "Orders that need a yes from staff appear here, oldest first.",
  },
  kitchen: { title: "The kitchen is clear", body: "Orders being made appear here." },
  ready: {
    title: "Nothing ready to serve",
    body: "When the kitchen marks an order ready, it appears here.",
  },
  done: {
    title: "No orders served yet today",
    body: "Served orders stay here for the rest of the day.",
  },
  closed: {
    title: "No cancelled orders today",
    body: "Declined and cancelled orders, with the reason, appear here.",
  },
};

function send(
  fn: (s: ActionState, fd: FormData) => Promise<ActionState>,
  fields: Record<string, string>,
) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fn(IDLE, fd);
}

function failed(state: ActionState): string | null {
  return state.status === "error" ? state.message : null;
}

export function OrdersBoard({
  orders,
  serverNow,
  branchId,
  canConfirm,
  canCreate,
  canServe,
  canCancel,
  canVoid,
  orderConfirmationRequired,
}: {
  orders: BoardOrderView[];
  /** ISO time on the server when the page was built, so the first paint matches the server's. */
  serverNow: string;
  branchId: string;
  canConfirm: boolean;
  /** May place an order for a guest from the New order screen. */
  canCreate: boolean;
  canServe: boolean;
  canCancel: boolean;
  canVoid: boolean;
  orderConfirmationRequired: boolean;
}) {
  const router = useRouter();
  const connection = useConnectionState();
  const counts = useMemo(() => countByTab(orders), [orders]);
  const [tab, setTab] = useState<BoardTab>(counts.waiting > 0 ? "waiting" : "active");
  const [service, setService] = useState<ServiceFilter>("all");
  const [query, setQuery] = useState("");
  // The clock starts at the server's time so the first paint matches, then ticks. A refresh brings a newer server time.
  const [tick, setTick] = useState(0);
  const now = Math.max(tick, new Date(serverNow).getTime());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<BoardOrderView | null>(null);
  const [declineReason, setDeclineReason] = useState<string>(DECLINE_REASONS[0]);
  const [declineNote, setDeclineNote] = useState("");
  const [editTarget, setEditTarget] = useState<BoardOrderView | null>(null);
  const [editQty, setEditQty] = useState<Record<string, number>>({});
  const [editNote, setEditNote] = useState("");
  const [cancelTarget, setCancelTarget] = useState<BoardOrderView | null>(null);
  const [cancelReason, setCancelReason] = useState<string>(CANCELLATION_REASONS[0]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const seenWaiting = useRef(
    new Set(orders.filter((o) => o.status === "pending_confirmation").map((o) => o.id)),
  );

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  const playAlertTone = useCallback((ctx = audioCtxRef.current) => {
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch {
      // Sound is a nicety; the order is on screen either way.
    }
  }, []);

  const unlockAudio = () => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") void ctx.resume();
      playAlertTone(ctx);
      setAudioUnlocked(true);
    } catch {
      // AudioContext unavailable
    }
  };

  // A new order waiting for staff plays the tone once, if sound was switched on (UX_5.2.2).
  useEffect(() => {
    const waitingIds = orders.filter((o) => o.status === "pending_confirmation").map((o) => o.id);
    if (audioUnlocked && waitingIds.some((id) => !seenWaiting.current.has(id))) playAlertTone();
    seenWaiting.current = new Set(waitingIds);
  }, [orders, audioUnlocked, playAlertTone]);

  const run = useCallback(
    async (action: () => Promise<ActionState>): Promise<boolean> => {
      if (submitting) return false;
      setSubmitting(true);
      setProblem(null);
      try {
        const result = await action();
        const message = failed(result);
        if (message) {
          setProblem(message);
          return false;
        }
        router.refresh();
        return true;
      } catch {
        setProblem("That did not go through. Check your connection and try again.");
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, router],
  );

  const handleConfirm = useCallback(
    (orderId: string) => run(() => send(confirmOrderAction, { orderId })),
    [run],
  );
  const handleServe = (orderId: string) => run(() => send(markOrderServedAction, { orderId }));
  const handleConfirmAll = () => run(() => send(confirmAllOrdersAction, { branchId }));

  const handleDeclineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget) return;
    const fields: Record<string, string> = { orderId: declineTarget.id, reason: declineReason };
    if (declineNote) fields.note = declineNote;
    if (await run(() => send(declineOrderAction, fields))) {
      setDeclineTarget(null);
      setDeclineNote("");
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (
      await run(() => send(cancelOrderAction, { orderId: cancelTarget.id, reason: cancelReason }))
    ) {
      setCancelTarget(null);
    }
  };

  const openEdit = (order: BoardOrderView) => {
    setEditTarget(order);
    setEditQty(Object.fromEntries(order.lines.map((l) => [l.id, l.quantity])));
    setEditNote("");
  };

  const keptLines = editTarget?.lines.filter((l) => (editQty[l.id] ?? l.quantity) > 0) ?? [];

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || keptLines.length === 0) return;
    const data = {
      orderId: editTarget.id,
      lines: keptLines.flatMap((l) =>
        l.itemId && l.variantId
          ? [
              {
                itemId: l.itemId,
                variantId: l.variantId,
                quantity: editQty[l.id] ?? l.quantity,
                modifierIds: l.modifiers.map((m) => m.id),
                ...(l.note ? { note: l.note } : {}),
              },
            ]
          : [],
      ),
      reason: "Lines adjusted by staff",
      ...(editNote ? { noteToCustomer: editNote } : {}),
    };
    if (await run(() => send(editAndConfirmOrderAction, { data: JSON.stringify(data) })))
      setEditTarget(null);
  };

  // What is on screen: the tab, the service filter and the search together.
  const visible = useMemo(() => {
    const list = orders.filter(
      (o) => inTab(o, tab) && matchesService(o, service) && matchesQuery(o, query),
    );
    // Work in the order guests have been waiting; finished orders newest first.
    const oldestFirst =
      tab === "active" || tab === "waiting" || tab === "kitchen" || tab === "ready";
    return list.sort(
      (a, b) =>
        (oldestFirst ? 1 : -1) * (a.placedAt < b.placedAt ? -1 : a.placedAt > b.placedAt ? 1 : 0),
    );
  }, [orders, tab, service, query]);

  const waitingVisible = useMemo(
    () => visible.filter((o) => o.status === "pending_confirmation"),
    [visible],
  );
  const rest = useMemo(() => visible.filter((o) => o.status !== "pending_confirmation"), [visible]);
  const focusedIndex = Math.max(
    0,
    waitingVisible.findIndex((o) => o.id === focusedId),
  );
  const focused = waitingVisible[focusedIndex];

  // Keyboard (UX_5.4.3): C confirm, D decline, arrows or J/K move, ? help. Only for orders waiting on staff.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
      if (e.key === "?") {
        e.preventDefault();
        setShowHelp((v) => !v);
      } else if (e.key === "ArrowDown" || e.key === "j") {
        if (waitingVisible.length === 0) return;
        e.preventDefault();
        setFocusedId(
          waitingVisible[Math.min(focusedIndex + 1, waitingVisible.length - 1)]?.id ?? null,
        );
      } else if (e.key === "ArrowUp" || e.key === "k") {
        if (waitingVisible.length === 0) return;
        e.preventDefault();
        setFocusedId(waitingVisible[Math.max(focusedIndex - 1, 0)]?.id ?? null);
      } else if ((e.key === "c" || e.key === "C") && canConfirm && focused) {
        e.preventDefault();
        void handleConfirm(focused.id);
      } else if ((e.key === "d" || e.key === "D") && canConfirm && focused) {
        e.preventDefault();
        setDeclineTarget(focused);
      } else if (e.key === "/") {
        e.preventDefault();
        document.getElementById("orders-search")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [waitingVisible, focusedIndex, focused, canConfirm, handleConfirm]);

  const tabs = BOARD_TABS.filter(
    (t) => t !== "waiting" || orderConfirmationRequired || counts.waiting > 0,
  );
  const permissions = { canConfirm, canServe, canCancel, canVoid };
  const filtering = query.trim() !== "" || service !== "all";
  const cancelStarted = cancelTarget ? kitchenStarted(cancelTarget) : false;

  const card = (order: BoardOrderView) => (
    <OrderCard
      key={order.id}
      order={order}
      now={now}
      focused={focused?.id === order.id}
      busy={submitting}
      permissions={permissions}
      onFocus={() => order.status === "pending_confirmation" && setFocusedId(order.id)}
      onConfirm={() => void handleConfirm(order.id)}
      onDecline={() => setDeclineTarget(order)}
      onEdit={() => openEdit(order)}
      onServe={() => void handleServe(order.id)}
      onCancel={() => {
        setCancelReason(CANCELLATION_REASONS[0]);
        setCancelTarget(order);
      }}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <ConnectionBanner state={connection} onRetry={() => router.refresh()} />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowHelp(true)}
              aria-label="Keyboard shortcuts"
              className="text-text-muted hover:text-text"
            >
              <HelpCircle className="size-4" />
            </Button>
          </div>
          <p className="text-sm text-text-muted">
            {orders.length === 0 ? (
              "No orders yet today."
            ) : (
              <>
                {orders.length} {orders.length === 1 ? "order" : "orders"} today ·{" "}
                <MoneyText
                  paise={orderValuePaise(orders)}
                  trimZeroDecimals
                  className="font-medium text-text"
                />{" "}
                ordered
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!audioUnlocked ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={unlockAudio}
              className="gap-2 border-warning text-warning hover:bg-warning/10"
            >
              <VolumeX className="size-4" aria-hidden="true" />
              <span>Sound off · Tap to start</span>
            </Button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm text-text-muted">
              <Volume2 className="size-4 text-state-accepted" aria-hidden="true" />
              <span>Sound on</span>
            </span>
          )}
          {canCreate ? (
            <Button asChild>
              <Link href="/app/orders/new">
                <Plus aria-hidden="true" />
                New order
              </Link>
            </Button>
          ) : null}
        </div>
      </header>

      {!orderConfirmationRequired ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--card-radius) border border-border bg-surface-sunken px-4 py-3 text-sm">
          <p className="text-text-muted">
            <span className="font-medium text-text">Orders are confirmed automatically.</span> Guest
            orders go straight to the kitchen; this screen follows them from there.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/app/kitchen">
              <ChefHat aria-hidden="true" />
              Open kitchen board
            </Link>
          </Button>
        </div>
      ) : null}

      {problem ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-(--card-radius) border border-state-late bg-surface px-4 py-3 text-sm text-state-late"
        >
          <p>{problem}</p>
          <button
            type="button"
            onClick={() => setProblem(null)}
            aria-label="Dismiss"
            className="shrink-0"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* The tabs double as the day's numbers. */}
      <div
        role="tablist"
        aria-label="Order progress"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      >
        {tabs.map((t) => {
          const selected = tab === t;
          const urgent = t === "waiting" && counts.waiting > 0;
          return (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setTab(t)}
              className={cn(
                "flex flex-col items-start gap-0.5 rounded-(--card-radius) border bg-surface px-4 py-3 text-left transition-colors",
                selected
                  ? "border-primary bg-primary-soft"
                  : "border-border hover:border-border-strong",
                urgent && !selected && "border-warning",
              )}
            >
              <span
                className={cn("font-mono text-2xl font-semibold tabular", urgent && "text-warning")}
              >
                {counts[t]}
              </span>
              <span className="text-sm text-text-muted">{BOARD_TAB_LABEL[t]}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <input
            id="orders-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search order number, table, guest or dish"
            aria-label="Search orders"
            className="h-10 w-full rounded-(--button-radius) border border-border bg-surface pr-3 pl-9 text-sm"
          />
        </div>
        <div
          role="group"
          aria-label="Order type"
          className="flex rounded-(--button-radius) border border-border bg-surface p-0.5"
        >
          {(Object.keys(SERVICE_FILTER_LABEL) as ServiceFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={service === s}
              onClick={() => setService(s)}
              className={cn(
                "rounded-[calc(var(--button-radius)-2px)] px-3 py-1.5 text-sm font-medium transition-colors",
                service === s ? "bg-primary-soft text-primary" : "text-text-muted hover:text-text",
              )}
            >
              {SERVICE_FILTER_LABEL[s]}
            </button>
          ))}
        </div>
        {canConfirm && waitingVisible.length > 1 ? (
          <Button
            type="button"
            onClick={handleConfirmAll}
            disabled={submitting}
            className="ml-auto gap-2"
          >
            <CheckCheck className="size-4" aria-hidden="true" />
            <span>Confirm all ({waitingVisible.length})</span>
          </Button>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-(--card-radius) border border-border bg-surface">
          {filtering ? (
            <EmptyState
              title="No orders match"
              body="Try a different search or order type."
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQuery("");
                    setService("all");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState title={EMPTY_COPY[tab].title} body={EMPTY_COPY[tab].body} />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {waitingVisible.length > 0 ? (
            <section aria-labelledby="waiting-heading" className="flex flex-col gap-3">
              {tab === "active" ? (
                <h2 id="waiting-heading" className="text-base font-semibold">
                  Waiting for you ({waitingVisible.length})
                </h2>
              ) : null}
              <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                {waitingVisible.map(card)}
              </div>
            </section>
          ) : null}
          {rest.length > 0 ? (
            <section aria-labelledby="rest-heading" className="flex flex-col gap-3">
              {tab === "active" && waitingVisible.length > 0 ? (
                <h2 id="rest-heading" className="text-base font-semibold">
                  In progress ({rest.length})
                </h2>
              ) : null}
              <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">{rest.map(card)}</div>
            </section>
          ) : null}
        </div>
      )}

      {/* Decline (UX_5.2.5) */}
      <Dialog
        open={Boolean(declineTarget)}
        onOpenChange={(open) => !open && setDeclineTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline order #{declineTarget?.orderNumber}</DialogTitle>
            <DialogDescription>
              Guests at {declineTarget?.tableLabel} will be informed with the reason you choose.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDeclineSubmit} className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Reason</legend>
              <div className="flex flex-col gap-1.5">
                {DECLINE_REASONS.map((r) => (
                  <label
                    key={r}
                    className="flex cursor-pointer items-center gap-2 rounded-(--button-radius) border border-border p-2.5 hover:bg-surface-sunken"
                  >
                    <input
                      type="radio"
                      name="declineReason"
                      value={r}
                      checked={declineReason === r}
                      onChange={(e) => setDeclineReason(e.target.value)}
                      className="size-4 text-primary"
                    />
                    <span className="text-sm">{r}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="declineNote" className="text-sm font-medium">
                Note to customer (optional)
              </label>
              <textarea
                id="declineNote"
                value={declineNote}
                onChange={(e) => setDeclineNote(e.target.value)}
                placeholder="E.g. Tandoor oven is reheating, ready in 20 minutes"
                rows={2}
                className="rounded-(--button-radius) border border-border p-2.5 text-sm"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeclineTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={submitting}>
                Decline order
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel an order already confirmed (UX_5.7.1) */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel order #{cancelTarget?.orderNumber}</DialogTitle>
            <DialogDescription>
              {cancelStarted
                ? "The kitchen has started this order. Cancelling marks it as wasted."
                : "This order has not started in the kitchen. Cancelling removes it from all counters."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCancelSubmit} className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">Reason</legend>
              <div className="flex flex-col gap-1.5">
                {CANCELLATION_REASONS.map((r) => (
                  <label
                    key={r}
                    className="flex cursor-pointer items-center gap-2 rounded-(--button-radius) border border-border p-2.5 hover:bg-surface-sunken"
                  >
                    <input
                      type="radio"
                      name="cancelReason"
                      value={r}
                      checked={cancelReason === r}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className="size-4 text-primary"
                    />
                    <span className="text-sm">{r}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCancelTarget(null)}>
                Keep order
              </Button>
              <Button type="submit" variant="danger" disabled={submitting}>
                Cancel order
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit before confirming (UX_5.2.4) */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Edit before confirming #{editTarget?.orderNumber}</DialogTitle>
            <DialogDescription>
              Adjust quantities or remove items. Saving will price the cart, update the order, and
              send it to the kitchen.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="flex flex-col gap-4">
            <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto pr-1">
              {keptLines.map((line) => (
                <li
                  key={line.id}
                  className="flex items-center justify-between gap-3 rounded-(--card-radius) border border-border p-3"
                >
                  <div className="flex items-start gap-2">
                    <DietaryMark
                      kind={(line.dietaryMark as DietaryKind) || "veg"}
                      className="mt-1"
                    />
                    <div>
                      <p className="text-sm font-medium">
                        {line.itemName}{" "}
                        {line.variantName !== "Regular" ? `(${line.variantName})` : ""}
                      </p>
                      <MoneyText
                        paise={line.unitTotalPaise}
                        trimZeroDecimals
                        className="text-xs text-text-muted"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <QtyStepper
                      value={editQty[line.id] ?? line.quantity}
                      onChange={(qty) => setEditQty((prev) => ({ ...prev, [line.id]: qty }))}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditQty((prev) => ({ ...prev, [line.id]: 0 }))}
                      className="text-text-muted hover:text-state-late"
                      aria-label="Remove item"
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {keptLines.length === 0 ? (
              <p role="status" className="text-sm text-text-muted">
                Keep at least one item, or decline the order instead.
              </p>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="editNote" className="text-sm font-medium">
                Note to customer
              </label>
              <textarea
                id="editNote"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="E.g. We reduced Paneer Tikka to 1 portion as the kitchen is running low."
                rows={2}
                className="rounded-(--button-radius) border border-border p-2.5 text-sm"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || keptLines.length === 0}>
                Save & confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Keyboard shortcuts (UX_5.4.3) */}
      <Dialog open={showHelp} onOpenChange={setShowHelp}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>
              Quickly review and accept orders using your keyboard.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2.5 text-sm">
            {(
              [
                ["Confirm focused order", ["C"]],
                ["Decline focused order", ["D"]],
                ["Next / previous waiting order", ["↓", "↑"]],
                ["Search orders", ["/"]],
                ["Toggle this help", ["?"]],
              ] as const
            ).map(([label, keys]) => (
              <div
                key={label}
                className="flex items-center justify-between border-b border-border py-1.5 last:border-b-0"
              >
                <span className="text-text-muted">{label}</span>
                <div className="flex gap-1">
                  {keys.map((k) => (
                    <kbd
                      key={k}
                      className="rounded border bg-surface px-2 py-0.5 font-mono text-xs font-semibold"
                    >
                      {k}
                    </kbd>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
