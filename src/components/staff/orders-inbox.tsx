"use client";

import Link from "next/link";
import * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCheck,
  ClockAlert,
  HelpCircle,
  Pencil,
  Plus,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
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
import { TicketSlip } from "@/components/shared/ticket-slip";
import { IDLE } from "@/lib/http/action";
import { cn } from "@/lib/cn";
import type { PendingOrderView } from "@/modules/orders/client";
import {
  confirmAllOrdersAction,
  confirmOrderAction,
  declineOrderAction,
  editAndConfirmOrderAction,
} from "@/app/(staff)/app/(shell)/orders/actions";

const DECLINE_REASONS = ["Item unavailable", "Kitchen closed", "Table problem", "Other"] as const;

export function OrdersInbox({
  initialOrders,
  branchId,
  canConfirm,
  canCreate,
  orderConfirmationRequired,
}: {
  initialOrders: PendingOrderView[];
  branchId: string;
  canConfirm: boolean;
  /** May place an order for a guest from the New order screen. */
  canCreate: boolean;
  orderConfirmationRequired: boolean;
}) {
  const router = useRouter();
  const orders = initialOrders;
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const connection = useConnectionState();
  const [declineTarget, setDeclineTarget] = useState<PendingOrderView | null>(null);
  const [declineReason, setDeclineReason] = useState<string>(DECLINE_REASONS[0]);
  const [declineNote, setDeclineNote] = useState("");
  const [editTarget, setEditTarget] = useState<PendingOrderView | null>(null);
  const [editLines, setEditLines] = useState<{ id: string; quantity: number }[]>([]);
  const [editNote, setEditNote] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const prevOrderIds = useRef(new Set(initialOrders.map((o) => o.id)));
  const audioCtxRef = useRef<AudioContext | null>(null);

  const unlockAudio = () => {
    try {
      const ctx = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        void ctx.resume();
      }
      playAlertTone(ctx);
      setAudioUnlocked(true);
    } catch {
      // AudioContext unavailable
    }
  };

  const playAlertTone = (ctx = audioCtxRef.current) => {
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
      // Ignore audio playback error
    }
  };

  useEffect(() => {
    // Play sound if new order arrived and audio is unlocked
    const currentIds = new Set(initialOrders.map((o) => o.id));
    const hasNew = initialOrders.some((o) => !prevOrderIds.current.has(o.id));
    if (hasNew && audioUnlocked) {
      playAlertTone();
    }
    prevOrderIds.current = currentIds;
  }, [initialOrders, audioUnlocked]);

  // Polling for live inbox freshness
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }, 6000);
    return () => clearInterval(interval);
  }, [router]);

  const handleConfirm = useCallback(
    async (orderId: string) => {
      if (submitting) return;
      setSubmitting(true);
      const fd = new FormData();
      fd.set("orderId", orderId);
      try {
        await confirmOrderAction(IDLE, fd);
        router.refresh();
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, router],
  );

  // Keyboard navigation (UX_5.4.3): C=confirm, D=decline, Arrows=move, ?=help
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT"
      ) {
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setShowHelp((prev) => !prev);
      } else if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(prev + 1, orders.length - 1));
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(prev - 1, 0));
      } else if ((e.key === "c" || e.key === "C") && canConfirm && orders[focusedIndex]) {
        e.preventDefault();
        void handleConfirm(orders[focusedIndex].id);
      } else if ((e.key === "d" || e.key === "D") && canConfirm && orders[focusedIndex]) {
        e.preventDefault();
        setDeclineTarget(orders[focusedIndex]);
      }
    },
    [orders, focusedIndex, canConfirm, handleConfirm],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const handleConfirmAll = async () => {
    if (submitting || orders.length === 0) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("branchId", branchId);
    try {
      await confirmAllOrdersAction(IDLE, fd);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeclineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineTarget || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("orderId", declineTarget.id);
    fd.set("reason", declineReason);
    if (declineNote) fd.set("note", declineNote);
    try {
      await declineOrderAction(IDLE, fd);
      setDeclineTarget(null);
      setDeclineNote("");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (order: PendingOrderView) => {
    setEditTarget(order);
    setEditLines(order.items.map((i) => ({ id: i.id, quantity: i.quantity })));
    setEditNote("");
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    const data = {
      orderId: editTarget.id,
      lines: editLines,
      reason: "Lines adjusted by staff",
      noteToCustomer: editNote || undefined,
    };
    fd.set("data", JSON.stringify(data));
    try {
      await editAndConfirmOrderAction(IDLE, fd);
      setEditTarget(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  if (!orderConfirmationRequired) {
    return (
      <div className="rounded-(--card-radius) border border-border bg-surface p-6 text-center">
        <h2 className="text-xl font-semibold">Automatic confirmation is active</h2>
        <p className="mt-2 text-text-muted">
          Staff confirmation is turned off for this outlet. Guest orders go directly to the kitchen
          boards.
        </p>
        <Button asChild className="mt-4">
          <Link href="/app/kitchen">Open kitchen board</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ConnectionBanner state={connection} onRetry={() => router.refresh()} />

      {/* Top action row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">
            Waiting for confirmation ({orders.length})
          </h1>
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

        <div className="flex flex-wrap items-center gap-2">
          {canCreate ? (
            <Button asChild>
              <Link href="/app/orders/new">
                <Plus aria-hidden="true" />
                New order
              </Link>
            </Button>
          ) : null}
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

          {canConfirm && orders.length > 1 ? (
            <Button
              type="button"
              onClick={handleConfirmAll}
              disabled={submitting}
              className="gap-2"
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              <span>Confirm all ({orders.length})</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Orders list */}
      {orders.length === 0 ? (
        <div className="rounded-(--card-radius) border border-border bg-surface p-12 text-center">
          <h2 className="text-xl font-semibold">Inbox is clear</h2>
          <p className="mt-2 text-text-muted">
            New orders from table phones will appear here in real time.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {orders.map((order, idx) => {
            const isFocused = idx === focusedIndex;
            const ageText = order.ageMinutes < 1 ? "Just now" : `${order.ageMinutes} min ago`;
            const isAmber = order.ageMinutes >= 1 && !order.isLate;
            const isRed = order.isLate;

            return (
              <div
                key={order.id}
                onClick={() => setFocusedIndex(idx)}
                className={cn(
                  "cursor-pointer transition-shadow rounded-(--card-radius)",
                  isFocused && "ring-2 ring-primary ring-offset-2",
                )}
              >
                <TicketSlip aria-label={`Order #${order.orderNumber}`}>
                  <TicketSlip.Header
                    number={String(order.orderNumber).padStart(3, "0")}
                    label={`${order.tableLabel} · ${order.participantName}`}
                    time={ageText}
                    trailing={
                      isRed ? (
                        <span className="inline-flex items-center gap-1 rounded-(--chip-radius) border border-state-late px-2 py-0.5 text-xs font-semibold text-state-late">
                          <ClockAlert className="size-3" aria-hidden="true" />
                          <span>Late</span>
                        </span>
                      ) : isAmber ? (
                        <span className="inline-flex items-center gap-1 rounded-(--chip-radius) border border-warning px-2 py-0.5 text-xs font-medium text-warning">
                          <span>{ageText}</span>
                        </span>
                      ) : null
                    }
                  />

                  <TicketSlip.Body>
                    <ul className="flex flex-col gap-2">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-start justify-between gap-2 text-sm"
                        >
                          <div className="flex items-start gap-1.5">
                            <DietaryMark
                              kind={(item.dietaryMark as DietaryKind) || "veg"}
                              className="mt-0.5"
                            />
                            <div>
                              <span className="font-medium">
                                {item.quantity} × {item.itemName}
                              </span>
                              {item.variantName !== "Regular" ? (
                                <span className="text-text-muted"> ({item.variantName})</span>
                              ) : null}
                              {item.modifiers.length > 0 ? (
                                <span className="block text-xs text-text-muted">
                                  {item.modifiers.map((m) => m.name).join(", ")}
                                </span>
                              ) : null}
                              {item.note ? (
                                <span className="block text-xs font-medium text-warning">
                                  &ldquo;{item.note}&rdquo;
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <MoneyText
                            paise={item.lineAmountPaise}
                            trimZeroDecimals
                            className="shrink-0"
                          />
                        </li>
                      ))}
                    </ul>
                  </TicketSlip.Body>

                  <TicketSlip.Footer>
                    <span className="text-sm text-text-muted">Total</span>
                    <MoneyText
                      paise={order.totalPaise}
                      trimZeroDecimals
                      className="text-lg font-semibold"
                    />
                  </TicketSlip.Footer>

                  {/* Actions. Only people who may confirm orders are offered them (UX_1.2.2). */}
                  {canConfirm ? (
                    <div className="flex items-center gap-2 border-t border-border bg-surface-sunken/40 p-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeclineTarget(order);
                        }}
                        className="text-text-muted hover:text-state-late"
                      >
                        Decline
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(order);
                        }}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleConfirm(order.id);
                        }}
                        disabled={submitting}
                        className="ml-auto font-semibold"
                      >
                        <Check className="size-4" aria-hidden="true" />
                        <span>Confirm order</span>
                      </Button>
                    </div>
                  ) : null}
                </TicketSlip>
              </div>
            );
          })}
        </div>
      )}

      {/* Decline modal (UX_5.2.5) */}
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
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Reason</label>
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
            </div>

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

      {/* Edit modal (UX_5.2.4) */}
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
              {editTarget?.items.map((item) => {
                const lineState = editLines.find((l) => l.id === item.id);
                const currentQty = lineState?.quantity ?? item.quantity;
                if (currentQty === 0) return null;

                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-(--card-radius) border border-border p-3"
                  >
                    <div className="flex items-start gap-2">
                      <DietaryMark
                        kind={(item.dietaryMark as DietaryKind) || "veg"}
                        className="mt-1"
                      />
                      <div>
                        <p className="font-medium text-sm">
                          {item.itemName}{" "}
                          {item.variantName !== "Regular" ? `(${item.variantName})` : ""}
                        </p>
                        <MoneyText
                          paise={item.unitTotalPaise}
                          trimZeroDecimals
                          className="text-xs text-text-muted"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <QtyStepper
                        value={currentQty}
                        onChange={(qty) => {
                          setEditLines((prev) =>
                            prev.map((l) => (l.id === item.id ? { ...l, quantity: qty } : l)),
                          );
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditLines((prev) =>
                            prev.map((l) => (l.id === item.id ? { ...l, quantity: 0 } : l)),
                          );
                        }}
                        className="text-text-muted hover:text-state-late"
                        aria-label="Remove item"
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>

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
              <Button type="submit" disabled={submitting}>
                Save & confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Keyboard shortcuts modal */}
      <Dialog open={showHelp} onOpenChange={setShowHelp}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>
              Quickly review and accept orders using your keyboard.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2.5 text-sm">
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-text-muted">Confirm focused order</span>
              <kbd className="rounded border bg-surface px-2 py-0.5 font-mono text-xs font-semibold">
                C
              </kbd>
            </div>
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-text-muted">Decline focused order</span>
              <kbd className="rounded border bg-surface px-2 py-0.5 font-mono text-xs font-semibold">
                D
              </kbd>
            </div>
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-text-muted">Next / Previous card</span>
              <div className="flex gap-1">
                <kbd className="rounded border bg-surface px-2 py-0.5 font-mono text-xs font-semibold">
                  ↓
                </kbd>
                <kbd className="rounded border bg-surface px-2 py-0.5 font-mono text-xs font-semibold">
                  ↑
                </kbd>
              </div>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-text-muted">Toggle this help</span>
              <kbd className="rounded border bg-surface px-2 py-0.5 font-mono text-xs font-semibold">
                ?
              </kbd>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
