"use client";

import { useId, useState } from "react";
import { Download, Plus, Printer, QrCode, Settings2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import type { ActionState } from "@/lib/http/action";
import { cn } from "@/lib/cn";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;
type Area = { id: string; name: string };

export type WaiterChoice = { userId: string; name: string };

export type TableTileData = {
  id: string;
  label: string;
  seats: number;
  areaId: string | null;
  status: "enabled" | "disabled";
  hasLiveQr: boolean;
};

/** "Add tables" with two modes: one table, or many such as Tables 1 to 20 (UX_2.4.1). */
export function AddTablesDialog({
  action,
  branchId,
  areas,
  defaultOpen = false,
}: {
  action: Action;
  branchId: string;
  areas: Area[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [mode, setMode] = useState<"one" | "many">("many");
  const id = useId();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" />
          Add tables
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add tables</DialogTitle>
          <DialogDescription>
            Each table gets its own QR code. You can print them next.
          </DialogDescription>
        </DialogHeader>
        <ActionForm
          action={action}
          submit={mode === "many" ? "Add tables" : "Add table"}
          pending="Adding"
          onSuccess={() => setOpen(false)}
        >
          <input type="hidden" name="branchId" value={branchId} />
          <input type="hidden" name="mode" value={mode} />
          <div role="radiogroup" aria-label="How many" className="grid grid-cols-2 gap-2">
            {(
              [
                ["many", "Add many"],
                ["one", "Add one"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "min-h-11 rounded-(--button-radius) border px-3 text-base font-medium",
                  mode === value
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border-strong bg-surface text-text",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === "many" ? (
            <>
              <TextField
                name="prefix"
                label="Name before the number"
                defaultValue="Table "
                hint="Tables 1 to 20 are named Table 1, Table 2 and so on."
              />
              <div className="grid grid-cols-2 gap-4">
                <TextField
                  name="from"
                  label="First number"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  defaultValue={1}
                  required
                />
                <TextField
                  name="to"
                  label="Last number"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  defaultValue={10}
                  required
                />
              </div>
            </>
          ) : (
            <TextField name="label" label="Table name or number" placeholder="Table 1" required />
          )}
          <TextField
            name="seats"
            label="Seats"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            defaultValue={4}
            className="max-w-32"
          />
          {areas.length > 0 ? (
            <SelectField
              name="areaId"
              label="Area"
              options={[
                { value: "", label: "No area" },
                ...areas.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
          ) : null}
          <p id={`${id}-note`} className="text-sm text-text-muted">
            Names that already exist are not repeated. If one clashes, nothing is added and we tell
            you which.
          </p>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

/** One table: its name, seats and status, with its QR code and edit options (UX_2.4.1 to UX_2.4.3). */
export function TableTile({
  table,
  areas,
  editAction,
  rotateAction,
  revokeAction,
  waiters,
  assignedWaiterId,
  waiterAction,
}: {
  table: TableTileData;
  areas: Area[];
  editAction: Action;
  rotateAction: Action;
  revokeAction: Action;
  /** People a manager can choose from, and the Server Action that saves the choice. Left out for people who cannot assign (issue #75). */
  waiters?: WaiterChoice[];
  assignedWaiterId?: string | null;
  waiterAction?: Action;
}) {
  const disabled = table.status === "disabled";
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-(--card-radius) border border-border bg-surface p-3",
        disabled && "bg-surface-sunken text-text-muted",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-lg font-medium">{table.label}</p>
          <p className="text-sm text-text-muted">
            {table.seats === 1 ? "1 seat" : `${table.seats} seats`}
          </p>
        </div>
        {disabled ? (
          <Badge>Not taking orders</Badge>
        ) : table.hasLiveQr ? (
          <Badge tone="success">QR ready</Badge>
        ) : (
          <Badge tone="warning">QR off</Badge>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <QrDialog table={table} rotateAction={rotateAction} revokeAction={revokeAction} />
        <EditDialog table={table} areas={areas} action={editAction} />
      </div>
      {waiters && waiterAction ? (
        <ActionForm action={waiterAction} submit="Save waiter" pending="Saving" submitVariant="outline" className="border-t border-border pt-3">
          <input type="hidden" name="tableId" value={table.id} />
          <SelectField
            name="userId"
            label="Waiter"
            hint="Calls and bill requests from this table reach this waiter first. Everyone else can still answer."
            defaultValue={assignedWaiterId ?? ""}
            options={[{ value: "", label: "No one in particular" }, ...waiters.map((w) => ({ value: w.userId, label: w.name }))]}
          />
        </ActionForm>
      ) : null}
    </li>
  );
}

function QrDialog({
  table,
  rotateAction,
  revokeAction,
}: {
  table: TableTileData;
  rotateAction: Action;
  revokeAction: Action;
}) {
  const [version, setVersion] = useState(0);
  const base = `/app/tables/qr/${table.id}`;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <QrCode aria-hidden="true" />
          QR code
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{table.label}: QR code</DialogTitle>
          <DialogDescription>Guests scan this code to see the menu and order.</DialogDescription>
        </DialogHeader>
        {table.hasLiveQr ? (
          <div className="flex flex-col items-center gap-3">
            {/* The code is a same-origin SVG that only a signed-in person with QR access can fetch. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={version}
              src={`${base}?format=svg&v=${version}`}
              alt={`QR code for ${table.label}`}
              width={224}
              height={224}
              className="size-56 rounded-(--card-radius) border border-border bg-paper p-2"
            />
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild variant="outline" size="sm">
                <a href={`${base}?format=svg&download=1`}>
                  <Download aria-hidden="true" />
                  Download SVG
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={`${base}?format=png&download=1`}>
                  <Download aria-hidden="true" />
                  Download PNG
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href={`/app/tables/print?table=${table.id}`} target="_blank" rel="noreferrer">
                  <Printer aria-hidden="true" />
                  Print
                </a>
              </Button>
            </div>
          </div>
        ) : (
          <Alert tone="warning">
            This table has no working QR code. Replace the code to make a new one.
          </Alert>
        )}
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <ActionForm
            action={rotateAction}
            submit="Replace code"
            pending="Replacing"
            submitVariant="outline"
            onSuccess={() => setVersion((v) => v + 1)}
          >
            <input type="hidden" name="tableId" value={table.id} />
            <p className="text-sm text-text-muted">
              The old QR code will stop working for new scans. People already ordering are not
              affected.
            </p>
          </ActionForm>
          {table.hasLiveQr ? (
            <ActionForm
              action={revokeAction}
              submit="Switch code off"
              pending="Switching off"
              submitVariant="outline"
            >
              <input type="hidden" name="tableId" value={table.id} />
            </ActionForm>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  table,
  areas,
  action,
}: {
  table: TableTileData;
  areas: Area[];
  action: Action;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Settings2 aria-hidden="true" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {table.label}</DialogTitle>
          <DialogDescription>
            A table that is not taking orders is greyed out and cannot start a new order.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={action} onSuccess={() => setOpen(false)}>
          <input type="hidden" name="tableId" value={table.id} />
          <TextField
            name="label"
            label="Table name or number"
            defaultValue={table.label}
            required
          />
          <TextField
            name="seats"
            label="Seats"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            defaultValue={table.seats}
            className="max-w-32"
          />
          {areas.length > 0 ? (
            <SelectField
              name="areaId"
              label="Area"
              defaultValue={table.areaId ?? ""}
              options={[
                { value: "", label: "No area" },
                ...areas.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
          ) : null}
          <StatusSwitch enabled={table.status === "enabled"} />
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

/** The form sends "enabled" or "disabled". A switch only sends "on" when it is on, so a hidden field carries the word. */
function StatusSwitch({ enabled }: { enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  return (
    <>
      <input type="hidden" name="status" value={on ? "enabled" : "disabled"} />
      <SwitchFieldControlled on={on} onChange={setOn} />
    </>
  );
}

function SwitchFieldControlled({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 accent-primary"
      />
      <span className="text-base">This table takes orders</span>
    </label>
  );
}
