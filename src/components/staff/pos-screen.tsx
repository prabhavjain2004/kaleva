"use client";

import * as React from "react";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Receipt, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CounterBoard } from "@/components/staff/counter-board";
import { LiveRefresh } from "@/components/staff/live-refresh";
import { StaffOrderScreen, type OrderTarget } from "@/components/staff/staff-order-screen";
import { cn } from "@/lib/cn";
import { formatInr } from "@/lib/money";
import type {
  CounterBoardView,
  OrderableTableView,
  StaffOrderResult,
  TableBoardItemView,
} from "@/modules/orders/client";
import type { PublicMenu } from "@/modules/publicsite/client";
import { groupFloor, tileNote, type FloorTile } from "./pos-floor";

export type PosView = "order" | "bill" | "counter";

const POS_REFRESH_MS = 10000;

/**
 * The POS: one screen for the whole service. The floor list on the left is every table and every walk-up or takeaway ticket in
 * the outlet. Picking one decides what the rest of the screen is about. **Order** takes the order and sends it to the kitchen,
 * **Bill** is the cashier's bill for that table, **Counter** is the board of tokens being made and ready. Nothing here is a new
 * way to price or pay: it puts the order screen, the bill and the counter board side by side and keeps each table's unsent order.
 */
export function PosScreen({
  branchId,
  menu,
  tables,
  board,
  counter,
  canBill,
  initialView,
  initialTarget,
  billSessionId,
  billSlot,
}: {
  branchId: string;
  menu: PublicMenu;
  tables: OrderableTableView[];
  board: TableBoardItemView[];
  counter: CounterBoardView;
  canBill: boolean;
  initialView: PosView;
  initialTarget: OrderTarget;
  /** The session whose bill the server rendered into `billSlot`, from the address. */
  billSessionId: string | null;
  billSlot: React.ReactNode;
}) {
  const router = useRouter();
  const [loadingBill, startTransition] = useTransition();
  const [view, setView] = useState<PosView>(initialView);
  const [target, setTarget] = useState<OrderTarget>(initialTarget);
  const [wantedBill, setWantedBill] = useState<string | null>(billSessionId);
  const [placed, setPlaced] = useState<StaffOrderResult | null>(null);

  const floor = groupFloor(board);
  const chosen =
    target.serviceType === "dine_in" && target.tableId
      ? (board.find((t) => t.kind === "table" && t.tableId === target.tableId) ?? null)
      : null;
  const counterCount = counter.making.length + counter.ready.length;

  const showBill = (sessionId: string | null) => {
    setView("bill");
    setWantedBill(sessionId);
    if (sessionId && sessionId !== billSessionId) {
      startTransition(() => {
        router.replace(`/app/pos?view=bill&session=${sessionId}`, { scroll: false });
      });
    }
  };

  const pick = (tile: FloorTile) => {
    if (tile.kind !== "table") {
      // A walk-up or takeaway ticket is looked after on the counter board, where Ready and Collected are.
      setView("counter");
      return;
    }
    setTarget({ serviceType: "dine_in", tableId: tile.tableId });
    if (view === "counter") setView("order");
    if (view === "bill") showBill(tile.sessionId);
  };

  const startTicket = (kind: "walk_up" | "takeaway") => {
    setTarget({ serviceType: kind, tableId: null });
    setView("order");
  };

  const onPlaced = (result: StaffOrderResult) => {
    setPlaced(result);
  };

  return (
    <div className="flex flex-col gap-4">
      {view === "counter" ? null : <LiveRefresh intervalMs={POS_REFRESH_MS} />}

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        <nav
          aria-label="Floor"
          className="flex flex-col gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pr-1"
        >
          <div className="grid grid-cols-2 gap-2">
            <TicketButton
              label="Walk-up"
              active={view === "order" && target.serviceType === "walk_up"}
              onClick={() => startTicket("walk_up")}
            />
            <TicketButton
              label="Takeaway"
              active={view === "order" && target.serviceType === "takeaway"}
              onClick={() => startTicket("takeaway")}
            />
          </div>

          <div className="flex gap-3 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {floor.areas.map((area) => (
              <section key={area.name} className="flex shrink-0 flex-col gap-1.5 lg:shrink">
                {floor.areas.length > 1 || area.name !== "Main floor" ? (
                  <h2 className="text-xs font-semibold text-text-muted">{area.name}</h2>
                ) : null}
                <div className="flex gap-2 lg:grid lg:grid-cols-2">
                  {area.tiles.map((tile) => (
                    <Tile
                      key={tile.tableId}
                      tile={tile}
                      selected={target.serviceType === "dine_in" && target.tableId === tile.tableId}
                      onClick={() => pick(tile)}
                    />
                  ))}
                </div>
              </section>
            ))}
            {floor.tickets.length > 0 ? (
              <section className="flex shrink-0 flex-col gap-1.5 lg:shrink">
                <h2 className="text-xs font-semibold text-text-muted">At the counter</h2>
                <div className="flex gap-2 lg:flex-col">
                  {floor.tickets.map((tile) => (
                    <Tile
                      key={tile.sessionId ?? tile.tableId}
                      tile={tile}
                      selected={false}
                      onClick={() => pick(tile)}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            {floor.areas.length === 0 && floor.tickets.length === 0 ? (
              <p className="text-sm text-text-muted">
                No tables are set up yet. Use Walk-up or Takeaway above.
              </p>
            ) : null}
          </div>
        </nav>

        <div className="flex min-w-0 flex-col gap-4">
          <div role="group" aria-label="POS view" className="flex flex-wrap items-center gap-2">
            <ViewButton active={view === "order"} onClick={() => setView("order")} icon={<ShoppingBag aria-hidden="true" />}>
              Order
            </ViewButton>
            {canBill ? (
              <ViewButton
                active={view === "bill"}
                onClick={() => showBill(chosen?.sessionId ?? wantedBill)}
                icon={<Receipt aria-hidden="true" />}
              >
                Bill
              </ViewButton>
            ) : null}
            <ViewButton active={view === "counter"} onClick={() => setView("counter")} icon={<UtensilsCrossed aria-hidden="true" />}>
              Counter
              {counterCount > 0 ? (
                <span className="ml-1 rounded-full bg-primary px-2 text-xs font-bold text-on-primary">{counterCount}</span>
              ) : null}
            </ViewButton>
            {view === "order" && chosen?.sessionId && canBill ? (
              <p className="ml-auto flex flex-wrap items-center gap-2 text-sm text-text-muted">
                <span>
                  {chosen.tableLabel} has {chosen.openOrderCount} open {chosen.openOrderCount === 1 ? "order" : "orders"},{" "}
                  {formatInr(chosen.totalPaise, { trimZeroDecimals: true })} so far
                </span>
                <Button size="sm" variant="outline" onClick={() => showBill(chosen.sessionId)}>
                  View bill
                </Button>
              </p>
            ) : null}
          </div>

          {/* Kept mounted while another view shows, so the unsent orders are not lost. */}
          <div className={cn(view === "order" ? "block" : "hidden")}>
            <StaffOrderScreen
              branchId={branchId}
              menu={menu}
              tables={tables}
              initialType={initialTarget.serviceType}
              initialTableId={initialTarget.tableId}
              target={target}
              onPlaced={onPlaced}
            />
          </div>

          {view === "bill" ? (
            wantedBill === null ? (
              <p className="rounded-(--card-radius) border border-dashed border-border-strong p-8 text-center text-text-muted">
                Pick a table that has an order to see its bill.
              </p>
            ) : wantedBill !== billSessionId || loadingBill ? (
              <p role="status" className="rounded-(--card-radius) border border-border p-8 text-center text-text-muted">
                Opening the bill…
              </p>
            ) : (
              billSlot
            )
          ) : null}

          {view === "counter" ? <CounterBoard initial={counter} /> : null}
        </div>
      </div>

      <Dialog open={placed !== null} onOpenChange={(open) => !open && setPlaced(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Check className="size-5 text-state-accepted" aria-hidden="true" />
              Order sent to the kitchen
            </DialogTitle>
            <DialogDescription>
              {placed?.placeLabel}
              {placed?.guestName ? ` · ${placed.guestName}` : ""} ·{" "}
              {placed ? formatInr(placed.totalPaise, { trimZeroDecimals: true }) : ""}
            </DialogDescription>
          </DialogHeader>
          {placed ? (
            <div className="flex flex-col items-center gap-1 py-2">
              <p className="text-sm text-text-muted">
                {placed.serviceType === "dine_in" ? "Order number" : "Token. Call it out"}
              </p>
              <p className="font-mono text-6xl font-bold tracking-tight">
                {placed.tokenNumber !== null ? placed.tokenNumber : String(placed.orderNumber).padStart(3, "0")}
              </p>
            </div>
          ) : null}
          <DialogFooter>
            {placed?.serviceType === "dine_in" && canBill ? (
              <Button
                variant="outline"
                onClick={() => {
                  showBill(placed.sessionId);
                  setPlaced(null);
                }}
              >
                View bill
              </Button>
            ) : null}
            {placed && placed.serviceType !== "dine_in" ? (
              <Button
                variant="outline"
                onClick={() => {
                  setView("counter");
                  setPlaced(null);
                }}
              >
                Open counter
              </Button>
            ) : null}
            <Button onClick={() => setPlaced(null)}>New order</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TicketButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <Button variant={active ? "primary" : "outline"} aria-pressed={active} onClick={onClick}>
      {label}
    </Button>
  );
}

function ViewButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Button variant={active ? "primary" : "outline"} aria-pressed={active} onClick={onClick}>
      {icon}
      {children}
    </Button>
  );
}

function Tile({ tile, selected, onClick }: { tile: FloorTile; selected: boolean; onClick: () => void }) {
  const note = tileNote(tile);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-14 min-w-28 flex-col items-start justify-center gap-0.5 rounded-(--card-radius) border px-3 py-2 text-left transition-colors lg:min-w-0",
        selected ? "border-primary bg-primary-soft" : "border-border-strong bg-surface hover:bg-surface-sunken",
      )}
    >
      <span className="text-sm font-semibold">{tile.label}</span>
      {note ? (
        <span className={cn("text-xs font-medium", note.tone === "late" ? "text-state-late" : note.tone === "busy" ? "text-primary" : "text-text-muted")}>
          {note.text}
        </span>
      ) : null}
    </button>
  );
}
