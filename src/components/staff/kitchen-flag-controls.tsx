"use client";

import * as React from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChefHat, Clock, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { IDLE } from "@/lib/http/action";
import {
  CANNOT_MAKE_REASONS,
  DELAY_REASONS,
  RECALL_REASONS,
  type KitchenFlagView,
  type PreparationTicketView,
} from "@/modules/orders/client";
import {
  flagCannotMakeAction,
  flagTicketDelayAction,
  recallTicketAction,
  resolveTicketFlagAction,
} from "@/app/(staff)/app/(shell)/kitchen/actions";

type Which = "recall" | "delay" | "cannot" | null;

/**
 * What the kitchen can say about one ticket besides moving it (issue #79): take a ready ticket back, say it is running late, or say a
 * dish cannot be made. It shows the tags that are in force (the word as well as the colour) and the buttons the person may use. Hiding a
 * button is only a convenience: the server asks for the same permission again.
 */
export function KitchenFlagControls({
  ticket,
  flags,
  canUpdate,
  canMarkSoldOut,
  canResolve,
}: {
  ticket: PreparationTicketView;
  flags: KitchenFlagView[];
  canUpdate: boolean;
  canMarkSoldOut: boolean;
  canResolve: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Which>(null);
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("");
  const [itemId, setItemId] = useState(ticket.items[0]?.id ?? "");
  const [soldOut, setSoldOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const delay = flags.find((f) => f.kind === "delay");
  const cannot = flags.filter((f) => f.kind === "cannot_make");
  const active = ticket.status === "accepted" || ticket.status === "preparing";
  const finished = ticket.status === "ready" || ticket.status === "cancelled";

  const reasons = open === "recall" ? RECALL_REASONS : open === "delay" ? DELAY_REASONS : CANNOT_MAKE_REASONS;

  const begin = (which: Exclude<Which, null>) => {
    setReason("");
    setMinutes("");
    setSoldOut(false);
    setError(null);
    setItemId(ticket.items[0]?.id ?? "");
    setOpen(which);
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason || !open) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set("ticketId", ticket.id);
    fd.set("reason", reason);
    try {
      let result;
      if (open === "recall") result = await recallTicketAction(IDLE, fd);
      else if (open === "delay") {
        fd.set("newEstimateMinutes", minutes);
        result = await flagTicketDelayAction(IDLE, fd);
      } else {
        fd.set("ticketItemId", itemId);
        fd.set("markSoldOut", soldOut ? "yes" : "no");
        result = await flagCannotMakeAction(IDLE, fd);
      }
      if (result.status === "error") {
        setError(result.message ?? "That did not go through.");
        return;
      }
      setOpen(null);
      router.refresh();
    } catch {
      setError("That did not go through. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resolve(flagId: string) {
    const fd = new FormData();
    fd.set("flagId", flagId);
    await resolveTicketFlagAction(IDLE, fd);
    router.refresh();
  }

  const showButtons = canUpdate && (ticket.status === "ready" || (active && ticket.items.length > 0) || (!finished && ticket.items.length > 0));
  if (!showButtons && !delay && cannot.length === 0 && !ticket.recalledAt) return null;

  return (
    <div className="flex flex-col gap-2 border-t border-dashed border-border px-3.5 py-2.5" onClick={(e) => e.stopPropagation()}>
      {ticket.recalledAt && ticket.status !== "ready" ? (
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-state-late">
          <Undo2 className="size-4" aria-hidden="true" />
          Back in the kitchen{ticket.recallReason ? `: ${ticket.recallReason}` : ""}
        </p>
      ) : null}
      {delay ? (
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-warning">
          <Clock className="size-4" aria-hidden="true" />
          <span>
            Running late: {delay.reason}
            {delay.newEstimateMinutes ? `, now about ${delay.newEstimateMinutes} min` : ""}
          </span>
          {canUpdate ? (
            <button type="button" onClick={() => void resolve(delay.id)} className="min-h-11 px-2 text-xs font-normal underline underline-offset-2">
              Back on time
            </button>
          ) : null}
        </p>
      ) : null}
      {cannot.map((f) => (
        <p key={f.id} className="flex flex-wrap items-center gap-2 text-sm font-semibold text-state-late">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <span>
            Needs a decision: {f.itemName ?? "a dish"} cannot be made ({f.reason}){f.soldOutSet ? ", marked sold out" : ""}
          </span>
          {canResolve ? (
            <button type="button" onClick={() => void resolve(f.id)} className="min-h-11 px-2 text-xs font-normal underline underline-offset-2">
              Decided
            </button>
          ) : null}
        </p>
      ))}

      {canUpdate ? (
        <div className="flex flex-wrap gap-2">
          {ticket.status === "ready" ? (
            <Button type="button" variant="outline" size="sm" className="h-11 gap-1.5" onClick={() => begin("recall")}>
              <Undo2 className="size-4" aria-hidden="true" />
              Recall
            </Button>
          ) : null}
          {active && !delay ? (
            <Button type="button" variant="outline" size="sm" className="h-11 gap-1.5" onClick={() => begin("delay")}>
              <Clock className="size-4" aria-hidden="true" />
              Running late
            </Button>
          ) : null}
          {!finished && ticket.items.length > 0 ? (
            <Button type="button" variant="outline" size="sm" className="h-11 gap-1.5" onClick={() => begin("cannot")}>
              <ChefHat className="size-4" aria-hidden="true" />
              Can&apos;t make this
            </Button>
          ) : null}
        </div>
      ) : null}

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>
              {open === "recall" ? "Take this ticket back" : open === "delay" ? "Running late" : "Can't make this"}
            </DialogTitle>
            <DialogDescription>
              {open === "recall"
                ? "The ticket goes back to being made, and the waiter sees it is back in the kitchen. A served order cannot be taken back."
                : open === "delay"
                  ? "The ticket stays where it is. The guest only sees that it is taking a little longer."
                  : "Nothing on the order changes by itself. The people who confirm orders are told, and decide what to do."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex flex-col gap-4">
            {open === "cannot" && ticket.items.length > 1 ? (
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Which dish
                <select
                  value={itemId}
                  onChange={(e) => setItemId(e.target.value)}
                  className="h-11 rounded-(--button-radius) border border-border bg-surface px-3 text-base"
                >
                  {ticket.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.quantity} × {i.itemName}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-sm font-medium">Why</legend>
              {reasons.map((r) => (
                <label key={r} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-(--button-radius) border border-border px-3">
                  <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="size-4" />
                  <span className="text-base">{r}</span>
                </label>
              ))}
            </fieldset>
            {open === "delay" ? (
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                New time in minutes (optional)
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={600}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  className="h-11 max-w-32 rounded-(--button-radius) border border-border px-3 text-base"
                />
              </label>
            ) : null}
            {open === "cannot" && canMarkSoldOut ? (
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-base">
                <input type="checkbox" checked={soldOut} onChange={(e) => setSoldOut(e.target.checked)} className="size-5" />
                Also mark this dish sold out here
              </label>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(null)}>
                Not now
              </Button>
              <Button type="submit" disabled={busy || !reason}>
                {open === "recall" ? "Take it back" : open === "delay" ? "Mark as late" : "Tell the team"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
