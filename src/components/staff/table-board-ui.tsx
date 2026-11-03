"use client";

import { useLiveRefresh } from "./use-live-refresh";
import * as React from "react";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Bell, LockOpen, Plus, Receipt, Users, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MoneyText } from "@/components/shared/money-text";
import { IDLE } from "@/lib/http/action";
import { cn } from "@/lib/cn";
import { TABLE_CLOSE_REASONS, type TableBoardItemView } from "@/modules/orders/client";
import {
  manualCloseTableAction,
  markTableCleanedAction,
  transferTableAction,
  unlockTableOrderingAction,
} from "@/app/(staff)/app/(shell)/tables/actions";


export function TableBoardView({
  branchId,
  waiterByTable = {},
  tables,
  canTransfer,
  canClose,
  canUnlock,
  canCreateOrder,
  canClean = false,
  reservedByTable = {},
}: {
  branchId: string;
  /** Table id to the first name or full name of the waiter who looks after it (issue #75). */
  waiterByTable?: Record<string, string>;
  tables: TableBoardItemView[];
  canTransfer: boolean;
  canClose: boolean;
  canUnlock: boolean;
  /** May place an order for a table from the New order screen. */
  canCreateOrder: boolean;
  /** May tap Cleaned on a table that needs cleaning (issue #80). Needs `sessions.view`. */
  canClean?: boolean;
  /** Table id to "7:30 pm · Name" for a booking starting within half an hour (issue #81). Shown as a Reserved line. */
  reservedByTable?: Record<string, string>;
}) {
  const router = useRouter();
  const [transferSource, setTransferSource] = useState<TableBoardItemView | null>(null);
  const [transferTargetId, setTransferTargetId] = useState<string>("");
  const [closeTarget, setCloseTarget] = useState<TableBoardItemView | null>(null);
  const [closeReason, setCloseReason] = useState<string>(TABLE_CLOSE_REASONS[0]);
  const [closeNote, setCloseNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Refresh the floor when something changes at the outlet (issue #42)
  useLiveRefresh(branchId);

  // Group tables by area (UX_5.8.1)
  const areas = Array.from(new Set(tables.map((t) => t.areaName)));
  const freeTables = tables.filter((t) => t.kind === "table" && t.status === "free");

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferSource?.sessionId || !transferTargetId || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("sessionId", transferSource.sessionId);
    fd.set("targetTableId", transferTargetId);
    try {
      await transferTableAction(IDLE, fd);
      setTransferSource(null);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeTarget?.sessionId || submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("sessionId", closeTarget.sessionId);
    fd.set("reason", closeReason);
    if (closeNote) fd.set("note", closeNote);
    try {
      await manualCloseTableAction(IDLE, fd);
      setCloseTarget(null);
      setCloseNote("");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCleaned = async (tableId: string) => {
    if (submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("tableId", tableId);
    try {
      await markTableCleanedAction(IDLE, fd);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlock = async (sessionId: string) => {
    if (submitting) return;
    setSubmitting(true);
    const fd = new FormData();
    fd.set("sessionId", sessionId);
    try {
      await unlockTableOrderingAction(IDLE, fd);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {areas.map((areaName) => {
        const areaTables = tables.filter((t) => t.areaName === areaName);

        return (
          <section key={areaName} className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold">{areaName}</h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {areaTables.map((t) => {
                const needsCleaning = t.status === "needs_cleaning";
                const isFree = t.status === "free" || needsCleaning;
                const isBillReq = t.status === "bill_requested";

                return (
                  <div
                    key={t.sessionId ?? t.tableId}
                    className={cn(
                      "flex flex-col justify-between rounded-(--card-radius) border p-4 transition-all min-h-44",
                      isFree
                        ? "border-border/70 bg-surface/50 opacity-80 hover:opacity-100"
                        : isBillReq
                          ? "border-state-late/60 bg-state-late/5 shadow-xs"
                          : "border-primary/40 bg-surface shadow-xs",
                    )}
                  >
                    <div>
                      {/* Top row: Label, seats, status */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-xl font-bold">{t.tableLabel}</span>
                          {t.kind === "table" ? (
                            <span className="ml-2 inline-flex items-center gap-1 text-xs text-text-muted">
                              <Users className="size-3" />
                              {t.seats}
                            </span>
                          ) : t.guestName ? (
                            <span className="ml-2 text-sm text-text-muted">{t.guestName}</span>
                          ) : null}
                          {t.kind === "table" && reservedByTable[t.tableId] ? (
                            <span className="block text-xs font-semibold text-primary">
                              Reserved {reservedByTable[t.tableId]}
                            </span>
                          ) : null}
                          {t.kind === "table" && waiterByTable[t.tableId] ? (
                            <span className="block text-xs text-text-muted">
                              Waiter: {waiterByTable[t.tableId]!.split(" ")[0]}
                            </span>
                          ) : null}
                        </div>

                        <span
                          className={cn(
                            "rounded-(--chip-radius) border px-2 py-0.5 text-xs font-semibold",
                            isFree
                              ? "border-border bg-surface-sunken text-text-muted"
                              : isBillReq
                                ? "border-state-late text-state-late bg-state-late/10"
                                : "border-primary text-primary bg-primary/10",
                          )}
                        >
                          {needsCleaning
                            ? t.cleaningMinutes !== null && t.cleaningMinutes > 0
                              ? `Needs cleaning · ${t.cleaningMinutes}m`
                              : "Needs cleaning"
                            : isFree
                              ? "Free"
                              : isBillReq ? "Bill requested" : "Ordering"}
                        </span>
                      </div>

                      {/* Middle: Active order info & alerts */}
                      {!isFree ? (
                        <div className="mt-3 flex flex-col gap-1.5 text-sm">
                          <div className="flex items-center justify-between text-text-muted">
                            <span>Open orders</span>
                            <span className="font-semibold text-text">{t.openOrderCount}</span>
                          </div>

                          <div className="flex items-center justify-between text-text-muted">
                            <span>Total</span>
                            <MoneyText
                              paise={t.totalPaise}
                              trimZeroDecimals
                              className="font-semibold text-text"
                            />
                          </div>

                          {t.oldestOrderMinutes !== null && t.oldestOrderMinutes > 0 ? (
                            <div className="flex items-center justify-between text-xs text-text-muted">
                              <span>Waiting</span>
                              <span className="font-mono">{t.oldestOrderMinutes}m</span>
                            </div>
                          ) : null}

                          {/* Indicator pills */}
                          <div className="mt-1 flex flex-wrap gap-1">
                            {t.hasCallWaiter ? (
                              <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 text-xs font-semibold text-warning">
                                <Bell className="size-3" />
                                Waiter call
                              </span>
                            ) : null}
                            {t.hasBillRequest ? (
                              <span className="inline-flex items-center gap-1 rounded bg-state-late/15 px-1.5 py-0.5 text-xs font-semibold text-state-late">
                                <Receipt className="size-3" />
                                Bill asked
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        <p className="mt-4 text-xs text-text-muted">
                          {needsCleaning ? "Clear the plates, then tap Cleaned." : "Ready for guests"}
                        </p>
                      )}
                    </div>

                    {/* A free table gets its own row with the button; an open table has it among its actions below. */}
                    {isFree && t.kind === "table" && ((needsCleaning && canClean) || canCreateOrder) ? (
                      <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                        {needsCleaning && canClean ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-11 px-3 text-sm"
                            disabled={submitting}
                            onClick={() => handleCleaned(t.tableId)}
                          >
                            Cleaned
                          </Button>
                        ) : null}
                        {canCreateOrder ? (
                          <Button asChild variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs">
                            <Link href={`/app/orders/new?type=dine_in&table=${t.tableId}`}>
                              <Plus className="size-3" aria-hidden="true" />
                              Add order
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Bottom actions for active sessions */}
                    {!isFree && t.sessionId ? (
                      <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                        {canCreateOrder && t.kind === "table" && !isBillReq ? (
                          <Button asChild variant="outline" size="sm" className="h-8 gap-1 px-2 text-xs">
                            <Link href={`/app/orders/new?type=dine_in&table=${t.tableId}`}>
                              <Plus className="size-3" aria-hidden="true" />
                              Add order
                            </Link>
                          </Button>
                        ) : null}

                        {isBillReq && canUnlock ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleUnlock(t.sessionId!)}
                            disabled={submitting}
                            className="h-8 gap-1 px-2 text-xs font-medium"
                          >
                            <LockOpen className="size-3" />
                            Unlock
                          </Button>
                        ) : null}

                        {canTransfer && t.kind === "table" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setTransferSource(t);
                              setTransferTargetId(freeTables[0]?.tableId ?? "");
                            }}
                            disabled={submitting || freeTables.length === 0}
                            className="h-8 gap-1 px-2 text-xs text-text-muted hover:text-text"
                          >
                            <ArrowRightLeft className="size-3" />
                            Move
                          </Button>
                        ) : null}

                        {canClose ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setCloseTarget(t)}
                            disabled={submitting}
                            className="ml-auto h-8 gap-1 px-2 text-xs text-text-muted hover:text-state-late"
                          >
                            <XCircle className="size-3" />
                            Close
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {/* Transfer Dialog (UX_5.8.2) */}
      <Dialog
        open={Boolean(transferSource)}
        onOpenChange={(open) => !open && setTransferSource(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move table {transferSource?.tableLabel}</DialogTitle>
            <DialogDescription>
              Transfer everything from {transferSource?.tableLabel} to an unoccupied table. The QR
              code on the new table will connect guests automatically.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTransferSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Select destination table</label>
              <select
                value={transferTargetId}
                onChange={(e) => setTransferTargetId(e.target.value)}
                className="h-11 rounded-(--button-radius) border border-border bg-bg px-3 text-sm font-medium"
                required
              >
                <option value="" disabled>
                  Choose a free table
                </option>
                {freeTables.map((ft) => (
                  <option key={ft.tableId} value={ft.tableId}>
                    {ft.tableLabel} ({ft.areaName}, {ft.seats} seats)
                  </option>
                ))}
              </select>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTransferSource(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || !transferTargetId}>
                Move to Table
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manual Close Dialog (UX_5.8.3, Tech_5.8.3) */}
      <Dialog open={Boolean(closeTarget)} onOpenChange={(open) => !open && setCloseTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close {closeTarget?.tableLabel}</DialogTitle>
            <DialogDescription>
              This table will be freed. Orders still waiting are declined, orders not yet served are cancelled, and anything served that is still unpaid is written off on the bill and shown in the daily close.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCloseSubmit} className="flex flex-col gap-4">
            {closeTarget && closeTarget.totalPaise > 0 ? (
              <div className="rounded-(--card-radius) border border-state-late/40 bg-state-late/10 p-3">
                <span className="text-xs font-semibold text-text-muted">Unpaid amount:</span>
                <p className="text-xl font-bold text-state-late">
                  <MoneyText paise={closeTarget.totalPaise} trimZeroDecimals />
                </p>
              </div>
            ) : null}

            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Reason for closing</label>
              <div className="flex flex-col gap-1.5">
                {TABLE_CLOSE_REASONS.map((r) => (
                  <label
                    key={r}
                    className="flex cursor-pointer items-center gap-2 rounded-(--button-radius) border border-border p-2.5 hover:bg-surface-sunken"
                  >
                    <input
                      type="radio"
                      name="closeReason"
                      value={r}
                      checked={closeReason === r}
                      onChange={(e) => setCloseReason(e.target.value)}
                      className="size-4 text-primary"
                    />
                    <span className="text-sm">{r}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="closeNote" className="text-sm font-medium">
                Additional note (optional)
              </label>
              <textarea
                id="closeNote"
                value={closeNote}
                onChange={(e) => setCloseNote(e.target.value)}
                placeholder="Details for management..."
                rows={2}
                className="rounded-(--button-radius) border border-border p-2.5 text-sm"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCloseTarget(null)}>
                Keep Open
              </Button>
              <Button type="submit" variant="danger" disabled={submitting}>
                Close Table
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
