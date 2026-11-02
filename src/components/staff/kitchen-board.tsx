"use client";

import { useLiveRefresh } from "./use-live-refresh";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ClockAlert, Flame, RotateCcw, Utensils, Volume2, VolumeX, Zap } from "lucide-react";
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
import { IDLE } from "@/lib/http/action";
import { cn } from "@/lib/cn";
import { isTicketLate, type KitchenFlagView, type PreparationTicketView, type TicketStatus } from "@/modules/orders/client";
import { KitchenFlagControls } from "./kitchen-flag-controls";
import type { StationView } from "@/modules/stations";
import {
  reassignTicketAction,
  serveOrderAction,
  transitionTicketAction,
} from "@/app/(staff)/app/(shell)/kitchen/actions";
import { cancelOrderAction, declineOrderAction } from "@/app/(staff)/app/(shell)/orders/actions";

function formatElapsed(createdMs: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - createdMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function KitchenBoard({
  branchId,
  initialTickets,
  stations,
  selectedStationId,
  canUpdate,
  canReassign,
  canCancel,
  canDecline = false,
  flags = [],
  canMarkSoldOut = false,
  canResolve = false,
}: {
  branchId: string;
  /** Kitchen flags in force at the outlet: running late, and dishes that cannot be made (issue #79). */
  flags?: KitchenFlagView[];
  /** May also switch a dish to sold out when saying it cannot be made. */
  canMarkSoldOut?: boolean;
  /** May say a "cannot make" has been decided. */
  canResolve?: boolean;
  initialTickets: PreparationTicketView[];
  stations: StationView[];
  selectedStationId?: string;
  canUpdate: boolean;
  canReassign: boolean;
  canCancel: boolean;
  /** Can decline an order that is still waiting in the kitchen queue, with a reason the guest sees (issue #39). */
  canDecline?: boolean;
}) {
  const router = useRouter();
  const tickets = initialTickets;
  const flagControls = (ticket: PreparationTicketView) => (
    <KitchenFlagControls
      ticket={ticket}
      flags={flags.filter((f) => f.ticketId === ticket.id)}
      canUpdate={canUpdate}
      canMarkSoldOut={canMarkSoldOut}
      canResolve={canResolve}
    />
  );
  const [activeStationId, setActiveStationId] = useState<string | undefined>(selectedStationId);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [wakeLocked, setWakeLocked] = useState(false);
  const connection = useConnectionState();
  const [submitting, setSubmitting] = useState(false);

  // Undo toast state (UX_5.3.2: 5 second undo toast after forward moves)
  const [undoAction, setUndoAction] = useState<{
    ticketId: string;
    previousStatus: TicketStatus;
    timerId: NodeJS.Timeout;
  } | null>(null);

  // Reassign dialog
  const [reassignTarget, setReassignTarget] = useState<PreparationTicketView | null>(null);
  const [targetStationId, setTargetStationId] = useState<string>("");

  // Cancel dialog (UX_5.7.1)
  const [cancelTarget, setCancelTarget] = useState<PreparationTicketView | null>(null);
  const [cancelReason, setCancelReason] = useState("Guest requested cancellation");

  // Detail dialog
  const [detailTarget, setDetailTarget] = useState<PreparationTicketView | null>(null);

  const prevTicketIds = useRef(new Set(initialTickets.map((t) => t.id)));
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Re-render timers every 5 seconds
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  // Live kitchen updates: refresh on a realtime signal, with a slow fallback (issue #42)
  useLiveRefresh(branchId);

  const unlockShift = async () => {
    // 1. Audio unlock
    try {
      const ctx = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        void ctx.resume();
      }
      playKitchenChime(ctx);
      setAudioUnlocked(true);
    } catch {
      // Audio unsupported
    }

    // 2. Screen Wake Lock (UX_5.3.3)
    if ("wakeLock" in navigator) {
      try {
        const lock = await navigator.wakeLock.request("screen");
        wakeLockRef.current = lock;
        setWakeLocked(true);
        lock.addEventListener("release", () => setWakeLocked(false));
      } catch {
        // WakeLock request rejected
      }
    }
  };

  const playKitchenChime = (ctx = audioCtxRef.current) => {
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.12); // E5
      osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.24); // G5
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.5);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    const hasNew = initialTickets.some((t) => !prevTicketIds.current.has(t.id));
    if (hasNew && audioUnlocked) {
      playKitchenChime();
    }
    prevTicketIds.current = new Set(initialTickets.map((t) => t.id));
  }, [initialTickets, audioUnlocked]);

  const handleMove = async (ticket: PreparationTicketView, nextStatus: TicketStatus) => {
    if (submitting) return;
    setSubmitting(true);

    const prevStatus = ticket.status;
    const fd = new FormData();
    fd.set("ticketId", ticket.id);
    fd.set("status", nextStatus);

    try {
      await transitionTicketAction(IDLE, fd);

      // Start 5s undo window (UX_5.3.2)
      if (undoAction) clearTimeout(undoAction.timerId);
      const timerId = setTimeout(() => setUndoAction(null), 5000);
      setUndoAction({ ticketId: ticket.id, previousStatus: prevStatus, timerId });

      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleUndo = async () => {
    if (!undoAction || submitting) return;
    setSubmitting(true);
    clearTimeout(undoAction.timerId);

    const fd = new FormData();
    fd.set("ticketId", undoAction.ticketId);
    fd.set("status", undoAction.previousStatus);

    try {
      await transitionTicketAction(IDLE, fd);
      setUndoAction(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleServeOrder = async (orderId: string) => {
    if (submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("orderId", orderId);
    try {
      await serveOrderAction(IDLE, fd);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleReassignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !targetStationId || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("ticketId", reassignTarget.id);
    fd.set("targetStationId", targetStationId);
    try {
      await reassignTicketAction(IDLE, fd);
      setReassignTarget(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("orderId", cancelTarget.orderId);
    fd.set("reason", cancelReason);
    try {
      await cancelOrderAction(IDLE, fd);
      setCancelTarget(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeclineSubmit = async () => {
    if (!cancelTarget || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("orderId", cancelTarget.orderId);
    fd.set("reason", cancelReason);
    try {
      await declineOrderAction(IDLE, fd);
      setCancelTarget(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  // Only an order the kitchen has not started can be declined; after that it can only be cancelled.
  const notStarted = cancelTarget?.status === "queued" || cancelTarget?.status === "accepted";

  // Filter tickets by station if one is chosen
  const filteredTickets = activeStationId
    ? tickets.filter((t) => t.stationId === activeStationId)
    : tickets;

  // Split into 3 columns (UX_5.3.1)
  const newColumn = filteredTickets.filter((t) => t.status === "queued" || t.status === "accepted");
  const kitchenColumn = filteredTickets.filter((t) => t.status === "preparing");
  const readyColumn = filteredTickets.filter((t) => t.status === "ready");

  return (
    <div className="flex flex-col gap-4 font-sans text-text antialiased">
      <ConnectionBanner state={connection} onRetry={() => router.refresh()} />

      {/* Top station & control bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--card-radius) border border-border bg-surface p-4">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">Kitchen Board</h1>
          {stations.length > 1 ? (
            <select
              value={activeStationId ?? ""}
              onChange={(e) => setActiveStationId(e.target.value || undefined)}
              className="h-10 rounded-(--button-radius) border border-border bg-bg px-3 text-sm font-semibold"
            >
              <option value="">All Counters ({filteredTickets.length})</option>
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : stations.length === 1 ? (
            <span className="rounded-(--chip-radius) border border-border bg-surface-sunken px-3 py-1 text-sm font-medium">
              {stations[0]?.name}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {!audioUnlocked ? (
            <Button
              type="button"
              variant="outline"
              onClick={unlockShift}
              className="h-12 gap-2 border-warning text-warning hover:bg-warning/10 px-4 text-base font-semibold"
            >
              <VolumeX className="size-5" aria-hidden="true" />
              <span>Start shift · Enable sound & awake</span>
            </Button>
          ) : (
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-state-accepted">
                <Volume2 className="size-4" aria-hidden="true" />
                <span>Sound on</span>
              </span>
              {wakeLocked ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted">
                  <Zap className="size-4 text-warning" aria-hidden="true" />
                  <span>Always on</span>
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* 3 Columns: New / In the kitchen / Ready (UX_5.3.1) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Column 1: New */}
        <section className="flex flex-col gap-3 rounded-(--card-radius) border border-border bg-surface-sunken/30 p-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <span className="size-2.5 rounded-full bg-state-queued" />
              <span>New</span>
              <span className="text-text-muted">({newColumn.length})</span>
            </h2>
          </div>

          <div className="flex flex-col gap-3">
            {newColumn.length === 0 ? (
              <p className="py-8 text-center text-sm text-text-muted">No new orders waiting</p>
            ) : (
              newColumn.map((ticket) => (
                <KitchenTicketCard
                  now={now}
                  key={ticket.id}
                  ticket={ticket}
                  canUpdate={canUpdate}
                  canReassign={canReassign}
                  canCancel={canCancel || canDecline}
                  onMove={() => void handleMove(ticket, "preparing")}
                  moveButtonLabel="Start"
                  moveButtonIcon={Flame}
                  onOpenReassign={() => {
                    setReassignTarget(ticket);
                    setTargetStationId(stations[0]?.id ?? "");
                  }}
                  onOpenCancel={() => setCancelTarget(ticket)}
                  onOpenDetail={() => setDetailTarget(ticket)}
                  controls={flagControls(ticket)}
                />
              ))
            )}
          </div>
        </section>

        {/* Column 2: In the kitchen */}
        <section className="flex flex-col gap-3 rounded-(--card-radius) border border-border bg-surface-sunken/30 p-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <span className="size-2.5 rounded-full bg-state-preparing" />
              <span>In the kitchen</span>
              <span className="text-text-muted">({kitchenColumn.length})</span>
            </h2>
          </div>

          <div className="flex flex-col gap-3">
            {kitchenColumn.length === 0 ? (
              <p className="py-8 text-center text-sm text-text-muted">No items currently cooking</p>
            ) : (
              kitchenColumn.map((ticket) => (
                <KitchenTicketCard
                  now={now}
                  key={ticket.id}
                  ticket={ticket}
                  canUpdate={canUpdate}
                  canReassign={canReassign}
                  canCancel={canCancel || canDecline}
                  onMove={() => void handleMove(ticket, "ready")}
                  moveButtonLabel="Mark ready"
                  moveButtonIcon={Check}
                  onOpenReassign={() => {
                    setReassignTarget(ticket);
                    setTargetStationId(stations[0]?.id ?? "");
                  }}
                  onOpenCancel={() => setCancelTarget(ticket)}
                  onOpenDetail={() => setDetailTarget(ticket)}
                  controls={flagControls(ticket)}
                />
              ))
            )}
          </div>
        </section>

        {/* Column 3: Ready */}
        <section className="flex flex-col gap-3 rounded-(--card-radius) border border-border bg-surface-sunken/30 p-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <span className="size-2.5 rounded-full bg-state-ready" />
              <span>Ready</span>
              <span className="text-text-muted">({readyColumn.length})</span>
            </h2>
          </div>

          <div className="flex flex-col gap-3">
            {readyColumn.length === 0 ? (
              <p className="py-8 text-center text-sm text-text-muted">
                No ready items to be served
              </p>
            ) : (
              readyColumn.map((ticket) => (
                <KitchenTicketCard
                  now={now}
                  key={ticket.id}
                  ticket={ticket}
                  canUpdate={canUpdate}
                  canReassign={canReassign}
                  canCancel={canCancel || canDecline}
                  onMove={() => void handleServeOrder(ticket.orderId)}
                  moveButtonLabel="Served"
                  moveButtonIcon={Utensils}
                  onOpenReassign={() => {
                    setReassignTarget(ticket);
                    setTargetStationId(stations[0]?.id ?? "");
                  }}
                  onOpenCancel={() => setCancelTarget(ticket)}
                  onOpenDetail={() => setDetailTarget(ticket)}
                  controls={flagControls(ticket)}
                />
              ))
            )}
          </div>
        </section>
      </div>

      {/* Undo Toast (UX_5.3.2) */}
      {undoAction ? (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-(--card-radius) border border-border bg-surface p-4 shadow-overlay">
          <span className="text-sm font-medium">Ticket moved.</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleUndo}
            className="h-9 gap-1.5 font-semibold text-primary"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>Undo (5s)</span>
          </Button>
        </div>
      ) : null}

      {/* Reassign Dialog (Tech_5.7.2) */}
      <Dialog
        open={Boolean(reassignTarget)}
        onOpenChange={(open) => !open && setReassignTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reassign ticket #{reassignTarget?.orderNumber}</DialogTitle>
            <DialogDescription>
              Move these items to another preparation counter in this outlet.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleReassignSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Target Counter</label>
              <select
                value={targetStationId}
                onChange={(e) => setTargetStationId(e.target.value)}
                className="h-11 rounded-(--button-radius) border border-border bg-bg px-3 text-sm font-medium"
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReassignTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                Reassign Counter
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Dialog (UX_5.7.1, Tech_5.7.1) */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel order #{cancelTarget?.orderNumber}</DialogTitle>
            <DialogDescription>
              {cancelTarget?.status === "preparing" || cancelTarget?.status === "ready" ? (
                <span className="block font-medium text-warning">
                  The kitchen has started this order. Cancelling marks it as wasted in reports.
                </span>
              ) : (
                "This order has not started in the kitchen. Cancelling removes it from all counters."
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCancelSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">
                {canDecline && notStarted ? "Reason (shown to the guest if you decline)" : "Reason for cancellation"}
              </label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                required
                className="h-11 rounded-(--button-radius) border border-border px-3 text-sm"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCancelTarget(null)}>
                Keep Order
              </Button>
              {canDecline && notStarted ? (
                <Button type="button" variant="outline" disabled={submitting} onClick={() => void handleDeclineSubmit()}>
                  Decline and tell guest
                </Button>
              ) : null}
              {canCancel ? (
                <Button type="submit" variant="danger" disabled={submitting}>
                  Cancel Order
                </Button>
              ) : null}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Ticket Detail Modal */}
      <Dialog open={Boolean(detailTarget)} onOpenChange={(open) => !open && setDetailTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Order #{detailTarget?.orderNumber} · {detailTarget?.tableLabel}
            </DialogTitle>
            <DialogDescription>
              Station: {detailTarget?.stationName} · Status: {detailTarget?.status}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 py-2">
            <h4 className="font-semibold text-sm">Dishes on this ticket:</h4>
            <ul className="flex flex-col gap-2">
              {detailTarget?.items.map((i) => (
                <li
                  key={i.id}
                  className="rounded-(--card-radius) border border-border p-2.5 text-sm"
                >
                  <div className="flex items-center gap-2 font-medium">
                    <DietaryMark kind={(i.dietaryMark as DietaryKind) || "veg"} />
                    <span>
                      {i.quantity} × {i.itemName}{" "}
                      {i.variantName !== "Regular" ? `(${i.variantName})` : ""}
                    </span>
                  </div>
                  {i.modifiers.length > 0 ? (
                    <p className="mt-1 text-xs text-text-muted">
                      {i.modifiers.map((m) => m.name).join(", ")}
                    </p>
                  ) : null}
                  {i.note ? (
                    <p className="mt-1 text-xs font-semibold text-warning">Note: {i.note}</p>
                  ) : null}
                </li>
              ))}
            </ul>

            {detailTarget && detailTarget.siblingTickets.length > 0 ? (
              <div className="mt-2 border-t border-border pt-2">
                <h4 className="mb-1.5 font-semibold text-xs text-text-muted">
                  Other stations on this order:
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {detailTarget.siblingTickets.map((s, idx) => (
                    <span
                      key={idx}
                      className="rounded border border-border bg-surface px-2 py-0.5 text-xs font-medium"
                    >
                      {s.stationName}: <span className="font-semibold">{s.status}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" onClick={() => setDetailTarget(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KitchenTicketCard({
  ticket,
  now,
  canUpdate,
  canReassign,
  canCancel,
  onMove,
  moveButtonLabel,
  moveButtonIcon: MoveIcon,
  onOpenReassign,
  onOpenCancel,
  onOpenDetail,
  controls,
}: {
  /** What the kitchen can say about this ticket besides moving it (issue #79). */
  controls?: React.ReactNode;
  ticket: PreparationTicketView;
  now: number;
  canUpdate: boolean;
  canReassign: boolean;
  canCancel: boolean;
  onMove: () => void;
  moveButtonLabel: string;
  moveButtonIcon: React.ComponentType<{ className?: string }>;
  onOpenReassign: () => void;
  onOpenCancel: () => void;
  onOpenDetail: () => void;
}) {
  const createdMs = new Date(ticket.createdAt).getTime();
  const elapsed = formatElapsed(createdMs, now);
  const diffMinutes = Math.floor((now - createdMs) / 60000);
  // Late is judged against the longest dish on the ticket, from when it was accepted (issue #78). A ticket whose dishes have no
  // time keeps the old yardstick of fifteen minutes.
  const estimate = ticket.estimateMinutes;
  const isLate =
    estimate !== null
      ? isTicketLate({
          estimateMinutes: estimate,
          acceptedAt: new Date(ticket.acceptedAt ?? ticket.createdAt),
          now: new Date(now),
        })
      : diffMinutes >= 15;

  return (
    <div
      onClick={onOpenDetail}
      className={cn(
        "cursor-pointer rounded-(--card-radius) border border-border bg-surface shadow-xs transition-colors hover:border-text-muted/60",
        isLate && "border-state-late/60 bg-state-late/5",
      )}
    >
      {/* Header: order number, table, elapsed timer */}
      <div className="flex items-center justify-between border-b border-border p-3">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-2xl font-bold tabular">
            #{String(ticket.orderNumber).padStart(3, "0")}
          </span>
          <span className="text-base font-semibold text-text-muted">{ticket.tableLabel}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-(--chip-radius) border px-2 py-0.5 font-mono text-xs font-semibold tabular",
              isLate
                ? "border-state-late text-state-late"
                : "border-border bg-surface-sunken text-text-muted",
            )}
          >
            {isLate ? <ClockAlert className="size-3" aria-hidden="true" /> : null}
            <span>{elapsed}</span>
            {/* A word as well as the colour, so Late is clear without it. */}
            {isLate ? <span>Late</span> : null}
          </span>
        </div>
      </div>

      {/* Items list with 18px+ text for distance reading (UX_5.3.1) */}
      <div className="flex flex-col gap-2.5 p-3.5">
        {ticket.items.map((item) => (
          <div key={item.id} className="flex items-start gap-2">
            <DietaryMark kind={(item.dietaryMark as DietaryKind) || "veg"} className="mt-1" />
            <div className="flex-1 min-w-0">
              <p className="text-lg font-bold leading-tight">
                {item.quantity} × {item.itemName}
                {item.variantName !== "Regular" ? (
                  <span className="font-normal text-text-muted text-base">
                    {" "}
                    ({item.variantName})
                  </span>
                ) : null}
                {item.prepMinutes ? (
                  <span className="ml-2 text-xs font-normal text-text-muted">About {item.prepMinutes} min</span>
                ) : null}
              </p>
              {item.modifiers.length > 0 ? (
                <p className="text-xs text-text-muted">
                  {item.modifiers.map((m) => m.name).join(", ")}
                </p>
              ) : null}
              {item.note ? (
                <p className="mt-0.5 text-sm font-semibold text-warning bg-warning/10 rounded px-1.5 py-0.5 inline-block">
                  &ldquo;{item.note}&rdquo;
                </p>
              ) : null}
            </div>
          </div>
        ))}

        {/* Sibling station progress chips (UX_5.3.4) */}
        {ticket.siblingTickets.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1 border-t border-dashed border-border pt-2">
            {ticket.siblingTickets.map((s, idx) => (
              <span
                key={idx}
                className={cn(
                  "rounded px-1.5 py-0.5 text-[11px] font-medium border",
                  s.status === "ready"
                    ? "border-state-ready text-state-ready bg-state-ready/10"
                    : s.status === "preparing"
                      ? "border-state-preparing text-state-preparing bg-state-preparing/10"
                      : "border-border text-text-muted bg-surface-sunken",
                )}
              >
                {s.stationName}: {s.status}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {controls}

      {/* 48px touch target action button (UX_5.3.1) */}
      <div className="flex items-center gap-2 border-t border-border bg-surface-sunken/40 p-2.5">
        {canReassign ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onOpenReassign();
            }}
            className="h-12 min-h-12 px-2.5 text-xs text-text-muted hover:text-text"
          >
            Move
          </Button>
        ) : null}

        {canCancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCancel();
            }}
            className="h-12 min-h-12 px-2.5 text-xs text-text-muted hover:text-state-late"
          >
            Cancel
          </Button>
        ) : null}

        {canUpdate ? (
          <Button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMove();
            }}
            className="ml-auto h-12 min-h-12 flex-1 gap-2 text-base font-bold shadow-sm"
          >
            <MoveIcon className="size-5" />
            <span>{moveButtonLabel}</span>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
