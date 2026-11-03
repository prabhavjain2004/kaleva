"use client";

import * as React from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Pencil, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import { IDLE, type ActionState } from "@/lib/http/action";
import { formatInZone, localDate, zonedParts } from "@/lib/time";
import { cn } from "@/lib/cn";
import { DEFAULT_DURATION_MINUTES, MANUAL_MOVES, SEATABLE } from "@/modules/reservations/client";
import type { ReservationStatus, ReservationView, WaitlistView } from "@/modules/reservations/client";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export type ReservationTable = { id: string; label: string; seats: number };

export type ReservationActions = {
  create: Action;
  update: Action;
  setStatus: Action;
  seat: Action;
  addWaitlist: Action;
  seatWaitlist: Action;
  leaveWaitlist: Action;
};

const STATUS_LABEL: Record<ReservationStatus, string> = {
  booked: "Booked",
  arrived: "Arrived",
  seated: "Seated",
  completed: "Done",
  cancelled: "Cancelled",
  no_show: "No-show",
};

const STATUS_TONE: Record<ReservationStatus, string> = {
  booked: "border-primary text-primary bg-primary/10",
  arrived: "border-success text-success bg-success/10",
  seated: "border-border text-text-muted bg-surface-sunken",
  completed: "border-border text-text-muted bg-surface-sunken",
  cancelled: "border-border text-text-muted bg-surface-sunken",
  no_show: "border-state-late text-state-late bg-state-late/10",
};

const MOVE_LABEL: Partial<Record<ReservationStatus, string>> = {
  arrived: "Arrived",
  cancelled: "Cancel",
  no_show: "No-show",
  completed: "Done",
};

function tableOptions(tables: ReservationTable[], none: string) {
  return [{ value: "", label: none }, ...tables.map((t) => ({ value: t.id, label: `${t.label} (${t.seats} seats)` }))];
}

/** A booking's date and time in the outlet's own clock, ready for the form. */
function localFields(iso: string, timezone: string): { date: string; time: string } {
  const at = new Date(iso);
  const p = zonedParts(at, timezone);
  return { date: localDate(at, timezone), time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` };
}

function BookingDialog({
  action,
  branchId,
  timezone,
  today,
  tables,
  booking,
  trigger,
}: {
  action: Action;
  branchId: string;
  timezone: string;
  today: string;
  tables: ReservationTable[];
  booking?: ReservationView;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const start = booking ? localFields(booking.startsAt, timezone) : { date: today, time: "19:00" };
  const minutes = booking ? Math.round((Date.parse(booking.endsAt) - Date.parse(booking.startsAt)) / 60_000) : DEFAULT_DURATION_MINUTES;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{booking ? "Change booking" : "Add a booking"}</DialogTitle>
          <DialogDescription>
            The table is held for the length you choose. Nobody is messaged: call the guest if the plan changes.
          </DialogDescription>
        </DialogHeader>
        <ActionForm
          action={action}
          submit={booking ? "Save booking" : "Add booking"}
          pending="Saving"
          onSuccess={() => setOpen(false)}
        >
          <input type="hidden" name="branchId" value={branchId} />
          {booking ? <input type="hidden" name="reservationId" value={booking.id} /> : null}
          <TextField name="guestName" label="Guest name" defaultValue={booking?.guestName ?? ""} required />
          <TextField
            name="phone"
            label="Mobile number"
            type="tel"
            inputMode="tel"
            hint={booking ? "Leave blank to keep the saved number." : "10 digits. Kept private and shown masked."}
            required={!booking}
          />
          <div className="grid grid-cols-2 gap-4">
            <TextField name="date" label="Date" type="date" defaultValue={start.date} required />
            <TextField name="time" label="Time" type="time" defaultValue={start.time} required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <TextField
              name="partySize"
              label="People"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              defaultValue={booking?.partySize ?? 2}
              required
            />
            <TextField
              name="durationMinutes"
              label="Stays (minutes)"
              type="number"
              inputMode="numeric"
              min={15}
              max={480}
              defaultValue={minutes}
            />
          </div>
          <SelectField name="tableId" label="Table" defaultValue={booking?.tableId ?? ""} options={tableOptions(tables, "Choose later")} />
          <TextField name="notes" label="Note" defaultValue={booking?.notes ?? ""} />
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

function WaitlistDialog({ action, branchId }: { action: Action; branchId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Plus aria-hidden="true" />
          Add to waitlist
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to the waitlist</DialogTitle>
          <DialogDescription>Say how long you told them to wait. It is a promise from you, not a forecast.</DialogDescription>
        </DialogHeader>
        <ActionForm action={action} submit="Add to waitlist" pending="Adding" onSuccess={() => setOpen(false)}>
          <input type="hidden" name="branchId" value={branchId} />
          <TextField name="guestName" label="Guest name" required />
          <TextField name="phone" label="Mobile number" type="tel" inputMode="tel" hint="10 digits. Kept private and shown masked." required />
          <div className="grid grid-cols-2 gap-4">
            <TextField name="partySize" label="People" type="number" inputMode="numeric" min={1} max={100} defaultValue={2} required />
            <TextField name="quotedWaitMinutes" label="Told to wait (minutes)" type="number" inputMode="numeric" min={0} max={600} />
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The Reservations tab on Tables and Floor (issue #81): today's bookings and the waitlist. Every button only asks; the server checks the
 * permission and the rules again, so a clash or a table in use comes back as a message here.
 */
export function ReservationsPanel({
  branchId,
  timezone,
  date,
  reservations,
  waitlist,
  tables,
  canManage,
  actions,
}: {
  branchId: string;
  timezone: string;
  /** The outlet's own date the list is for (YYYY-MM-DD). */
  date: string;
  reservations: ReservationView[];
  waitlist: WaitlistView[];
  tables: ReservationTable[];
  canManage: boolean;
  actions: ReservationActions;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [seatTable, setSeatTable] = useState<Record<string, string>>({});

  async function run(action: Action, fields: Record<string, string>) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    try {
      const result = await action(IDLE, fd);
      if (result.status === "error") setNote({ tone: "error", text: result.message });
      else setNote(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const clock = (iso: string) => formatInZone(new Date(iso), timezone, { hour: "numeric", minute: "2-digit" });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-text-muted">
          <CalendarClock className="size-4" aria-hidden="true" />
          Bookings for {formatInZone(new Date(`${date}T12:00:00Z`), "UTC", { dateStyle: "medium" })}
        </p>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <BookingDialog
              action={actions.create}
              branchId={branchId}
              timezone={timezone}
              today={date}
              tables={tables}
              trigger={
                <Button>
                  <Plus aria-hidden="true" />
                  Add booking
                </Button>
              }
            />
            <WaitlistDialog action={actions.addWaitlist} branchId={branchId} />
          </div>
        ) : null}
      </div>

      {note ? (
        <p role="status" className={cn("text-sm", note.tone === "error" ? "text-danger" : "text-text-muted")}>
          {note.text}
        </p>
      ) : null}

      <section aria-label="Bookings" className="flex flex-col gap-3">
        {reservations.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-text-muted">No bookings for this day.</CardContent>
          </Card>
        ) : (
          reservations.map((r) => {
            const moves = MANUAL_MOVES[r.status].filter((s) => MOVE_LABEL[s]);
            const canSeat = canManage && SEATABLE.includes(r.status);
            const chosen = seatTable[r.id] ?? r.tableId ?? "";
            return (
              <Card key={r.id}>
                <CardContent className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-lg font-semibold">
                        {clock(r.startsAt)} · {r.guestName}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-3 text-sm text-text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Users className="size-3.5" aria-hidden="true" />
                          {r.partySize}
                        </span>
                        <span>{r.tableLabel ?? "No table yet"}</span>
                        <span>{r.phone}</span>
                      </p>
                      {r.notes ? <p className="mt-1 text-sm text-text-muted">{r.notes}</p> : null}
                    </div>
                    <span className={cn("rounded-(--chip-radius) border px-2 py-0.5 text-xs font-semibold", STATUS_TONE[r.status])}>
                      {STATUS_LABEL[r.status]}
                    </span>
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      {canSeat ? (
                        <>
                          <select
                            aria-label={`Table for ${r.guestName}`}
                            className="h-11 rounded-(--button-radius) border border-border-strong bg-surface px-2 text-sm"
                            value={chosen}
                            onChange={(e) => setSeatTable((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          >
                            <option value="">Choose a table</option>
                            {tables.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label} ({t.seats} seats)
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            className="h-11 px-4"
                            disabled={busy || !chosen}
                            onClick={() => run(actions.seat, { reservationId: r.id, tableId: chosen })}
                          >
                            Seat now
                          </Button>
                        </>
                      ) : null}
                      {moves.map((s) => (
                        <Button
                          key={s}
                          variant="outline"
                          size="sm"
                          className="h-11 px-4"
                          disabled={busy}
                          onClick={() => run(actions.setStatus, { reservationId: r.id, status: s })}
                        >
                          {MOVE_LABEL[s]}
                        </Button>
                      ))}
                      {r.status === "booked" || r.status === "arrived" ? (
                        <BookingDialog
                          action={actions.update}
                          branchId={branchId}
                          timezone={timezone}
                          today={date}
                          tables={tables}
                          booking={r}
                          trigger={
                            <Button variant="outline" size="sm" className="h-11 px-4">
                              <Pencil className="size-3.5" aria-hidden="true" />
                              Change
                            </Button>
                          }
                        />
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        )}
      </section>

      <section aria-label="Waitlist" className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold">Waitlist ({waitlist.length})</h3>
        {waitlist.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-text-muted">Nobody is waiting.</CardContent>
          </Card>
        ) : (
          waitlist.map((w) => {
            const chosen = seatTable[w.id] ?? "";
            return (
              <Card key={w.id}>
                <CardContent className="flex flex-col gap-3 p-4">
                  <div>
                    <p className="text-lg font-semibold">{w.guestName}</p>
                    <p className="flex flex-wrap items-center gap-x-3 text-sm text-text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Users className="size-3.5" aria-hidden="true" />
                        {w.partySize}
                      </span>
                      <span>Waiting {w.waitingMinutes} min</span>
                      {w.quotedWaitMinutes !== null ? <span>Told {w.quotedWaitMinutes} min</span> : null}
                      <span>{w.phone}</span>
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <select
                        aria-label={`Table for ${w.guestName}`}
                        className="h-11 rounded-(--button-radius) border border-border-strong bg-surface px-2 text-sm"
                        value={chosen}
                        onChange={(e) => setSeatTable((prev) => ({ ...prev, [w.id]: e.target.value }))}
                      >
                        <option value="">Choose a table</option>
                        {tables.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label} ({t.seats} seats)
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        className="h-11 px-4"
                        disabled={busy || !chosen}
                        onClick={() => run(actions.seatWaitlist, { entryId: w.id, tableId: chosen })}
                      >
                        Seat now
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-11 px-4"
                        disabled={busy}
                        onClick={() => run(actions.leaveWaitlist, { entryId: w.id })}
                      >
                        Left
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        )}
      </section>
    </div>
  );
}
