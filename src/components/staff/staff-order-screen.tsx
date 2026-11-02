"use client";

import * as React from "react";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { Check, ShoppingBag } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ChoiceCards } from "@/components/shared/choice-cards";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { QtyStepper } from "@/components/shared/qty-stepper";
import {
  cartReducer,
  itemCount,
  toPricingCart,
  type CartEntry,
} from "@/components/public/cart-state";
import { ItemSheet } from "@/components/public/item-sheet";
import { MenuBrowser } from "@/components/public/menu-browser";
import { formatInr } from "@/lib/money";
import { cn } from "@/lib/cn";
import { priceCart } from "@/modules/pricing";
import type { OrderableTableView, ServiceType, StaffOrderResult } from "@/modules/orders/client";
import type { PublicMenu } from "@/modules/publicsite/client";
import { placeStaffOrderAction } from "@/app/(staff)/app/(shell)/orders/new/actions";

type Item = PublicMenu["items"][number];

const TYPE_OPTIONS = [
  { value: "dine_in", label: "Table", description: "Serve at a table" },
  { value: "walk_up", label: "Walk-up", description: "Guest at the counter" },
  { value: "takeaway", label: "Takeaway", description: "Packed to go" },
] as const;

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** An unsent order kept for one table or ticket while staff look after another. */
type Draft = { entries: CartEntry[]; guestName: string; guestPhone: string };

/** Where an order goes, when the screen around this one decides (the POS floor list). */
export type OrderTarget = { serviceType: ServiceType; tableId: string | null };

/**
 * The staff "New order" screen. Left: the live menu, the same one guests see. Right (or the bottom sheet on a phone): who the order
 * is for, what is in it and the button. The totals shown are an estimate from the shared pricing function; the server prices
 * the order again and its answer is final. A retry after a bad connection sends the same request key, so it can never place two.
 *
 * On its own page it asks for the table or ticket itself and shows a dialog when the order is sent. Inside the POS the floor list
 * decides the target (`target`), each target keeps its own unsent order, and the POS is told when an order is sent (`onPlaced`).
 */
export function StaffOrderScreen({
  branchId,
  menu,
  tables,
  initialType,
  initialTableId,
  target,
  onPlaced,
}: {
  branchId: string;
  menu: PublicMenu;
  tables: OrderableTableView[];
  initialType: ServiceType;
  initialTableId: string | null;
  target?: OrderTarget;
  onPlaced?: (result: StaffOrderResult) => void;
}) {
  const controlled = target !== undefined;
  const [ownType, setServiceType] = useState<ServiceType>(initialType);
  const [ownTableId, setTableId] = useState<string | null>(initialTableId);
  const serviceType = target?.serviceType ?? ownType;
  const tableId = target ? target.tableId : ownTableId;
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [entries, dispatch] = useReducer(cartReducer, [] as CartEntry[]);
  const [selected, setSelected] = useState<Item | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [placed, setPlaced] = useState<StaffOrderResult | null>(null);
  const attemptKey = useRef<string | null>(null);

  // Moving to another table or ticket sets the unsent order aside and brings back the one that was there.
  const draftKey = serviceType === "dine_in" ? `dine_in:${tableId ?? ""}` : serviceType;
  const [seenDraftKey, setSeenDraftKey] = useState(draftKey);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  if (controlled && draftKey !== seenDraftKey) {
    setDrafts({ ...drafts, [seenDraftKey]: { entries, guestName, guestPhone } });
    setSeenDraftKey(draftKey);
    const back = drafts[draftKey];
    dispatch({ type: "replace", entries: back?.entries ?? [] });
    setGuestName(back?.guestName ?? "");
    setGuestPhone(back?.guestPhone ?? "");
    setError(null);
    setFieldErrors({});
  }

  // Any change to the order makes it a different request, so it gets a fresh key. A plain retry keeps the key.
  useEffect(() => {
    attemptKey.current = null;
  }, [entries, serviceType, tableId, guestName, guestPhone]);

  const estimate = useMemo(
    () =>
      priceCart(
        toPricingCart(entries),
        { items: menu.items },
        {
          timezone: menu.timezone,
          open: true,
          orderingEnabled: true,
          pricesIncludeTax: menu.pricesIncludeTax,
          serviceChargeBps: menu.serviceCharge.bps,
          serviceChargeTaxable: menu.serviceCharge.taxable,
        },
        new Date(),
      ),
    [entries, menu],
  );
  const itemsById = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu.items]);
  const quantities = useMemo(() => {
    const q: Record<string, number> = {};
    for (const e of entries) q[e.itemId] = (q[e.itemId] ?? 0) + e.quantity;
    return q;
  }, [entries]);
  const areas = useMemo(
    () => Array.from(new Set(tables.map((t) => t.areaName))),
    [tables],
  );

  const count = itemCount(entries);
  const chosenTable = tables.find((t) => t.id === tableId) ?? null;
  const needsTable = serviceType === "dine_in";
  const billAsked = needsTable && chosenTable?.billRequested === true;
  const ready = entries.length > 0 && (!needsTable || chosenTable !== null) && !billAsked;

  const add = (entry: Omit<CartEntry, "id">) => {
    dispatch({ type: "add", entry });
    setError(null);
  };
  const quickAdd = (item: Item) => {
    const variant = item.variants.find((v) => v.available) ?? item.variants[0];
    if (variant) add({ itemId: item.id, variantId: variant.id, quantity: 1, modifierIds: [], note: "" });
  };

  async function place(): Promise<void> {
    if (!ready || submitting) return;
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    const key = (attemptKey.current ??= newKey());
    const fd = new FormData();
    fd.set("idempotencyKey", key);
    fd.set(
      "data",
      JSON.stringify({
        branchId,
        serviceType,
        ...(needsTable && tableId ? { tableId } : {}),
        guestName: guestName.trim(),
        guestPhone: guestPhone.trim(),
        cart: {
          lines: toPricingCart(entries).lines.map((l) => ({
            itemId: l.itemId,
            variantId: l.variantId,
            quantity: l.quantity,
            modifierIds: l.modifierIds ?? [],
            ...(l.note ? { note: l.note } : {}),
          })),
        },
      }),
    );
    try {
      const result = await placeStaffOrderAction({ status: "idle" }, fd);
      if (result.status === "ok" && result.data) {
        setPanelOpen(false);
        if (onPlaced) {
          startNext();
          onPlaced(result.data);
        } else {
          setPlaced(result.data);
        }
      } else if (result.status === "error") {
        setError(result.message);
        setFieldErrors(result.fields ?? {});
      }
    } catch {
      setError("We could not reach the server. Check the connection and try again. Your order is kept.");
    } finally {
      setSubmitting(false);
    }
  }

  function startNext(): void {
    dispatch({ type: "clear" });
    setGuestName("");
    setGuestPhone("");
    setPlaced(null);
    setError(null);
    setFieldErrors({});
    attemptKey.current = null;
  }

  const panel = (
    <div className="flex flex-col gap-5">
      {controlled ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm text-text-muted">Order for</p>
          <p className="text-lg font-semibold">
            {serviceType === "dine_in"
              ? (chosenTable?.label ?? "Choose a table on the left")
              : serviceType === "walk_up"
                ? "Walk-up guest"
                : "Takeaway"}
          </p>
          {fieldErrors["tableId"]?.[0] ? (
            <p role="alert" className="text-sm text-danger">
              {fieldErrors["tableId"][0]}
            </p>
          ) : null}
          {chosenTable?.occupied && !billAsked ? (
            <p className="text-sm text-text-muted">
              Guests are already at this table. The order is added to the same bill.
            </p>
          ) : null}
          {billAsked ? (
            <Alert tone="warning">
              The bill has been asked for at this table. Unlock ordering on the Tables screen first.
            </Alert>
          ) : null}
        </div>
      ) : (
        <ChoiceCards
          name="serviceType"
          legend="Order for"
          columns={3}
          options={TYPE_OPTIONS}
          defaultValue={serviceType}
          onValueChange={(v) => setServiceType(v as ServiceType)}
        />
      )}

      {needsTable && !controlled ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Table</legend>
          {tables.length === 0 ? (
            <p className="text-sm text-text-muted">
              This outlet has no tables yet. Choose walk-up or takeaway.
            </p>
          ) : (
            areas.map((areaName) => (
              <div key={areaName} className="flex flex-col gap-1.5">
                {areas.length > 1 ? (
                  <p className="text-xs font-semibold text-text-muted">{areaName}</p>
                ) : null}
                <div className="grid grid-cols-3 gap-2">
                  {tables
                    .filter((t) => t.areaName === areaName)
                    .map((t) => {
                      const on = t.id === tableId;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setTableId(t.id)}
                          className={cn(
                            "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-(--card-radius) border px-2 py-2 text-sm font-semibold transition-colors",
                            on
                              ? "border-primary bg-primary-soft"
                              : "border-border-strong bg-surface hover:bg-surface-sunken",
                          )}
                        >
                          <span>{t.label}</span>
                          {t.billRequested ? (
                            <span className="text-xs font-medium text-state-late">Bill asked</span>
                          ) : t.occupied ? (
                            <span className="text-xs font-medium text-primary">In use</span>
                          ) : null}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))
          )}
          {fieldErrors["tableId"]?.[0] ? (
            <p role="alert" className="text-sm text-danger">
              {fieldErrors["tableId"][0]}
            </p>
          ) : null}
          {chosenTable?.occupied && !billAsked ? (
            <p className="text-sm text-text-muted">
              Guests are already at this table. The order is added to the same bill.
            </p>
          ) : null}
          {billAsked ? (
            <Alert tone="warning">
              The bill has been asked for at this table. Unlock ordering on the Tables screen first.
            </Alert>
          ) : null}
        </fieldset>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <Field
          label="Guest name (optional)"
          htmlFor="staff-order-name"
          error={fieldErrors["guestName"]?.[0]}
        >
          <Input
            id="staff-order-name"
            value={guestName}
            maxLength={40}
            autoComplete="off"
            onChange={(e) => setGuestName(e.target.value)}
            aria-invalid={fieldErrors["guestName"] ? true : undefined}
          />
        </Field>
        <Field
          label="Mobile number (optional)"
          htmlFor="staff-order-phone"
          error={fieldErrors["guestPhone"]?.[0]}
        >
          <Input
            id="staff-order-phone"
            type="tel"
            inputMode="tel"
            value={guestPhone}
            maxLength={25}
            autoComplete="off"
            onChange={(e) => setGuestPhone(e.target.value)}
            aria-invalid={fieldErrors["guestPhone"] ? true : undefined}
          />
        </Field>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Order</h2>
        {entries.length === 0 ? (
          <p className="rounded-(--card-radius) border border-dashed border-border-strong p-4 text-center text-sm text-text-muted">
            Nothing yet. Tap a dish on the menu to add it.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {entries.map((e, index) => {
              const item = itemsById.get(e.itemId);
              const variant = item?.variants.find((v) => v.id === e.variantId);
              const priced = estimate.lines.find((l) => l.lineIndex === index);
              const extras =
                item?.modifierGroups.flatMap((g) =>
                  g.modifiers.filter((m) => e.modifierIds.includes(m.id)),
                ) ?? [];
              const issue = estimate.issues.find((i) => i.lineIndex === index)?.message;
              return (
                <li key={e.id} className="flex flex-col gap-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-1.5">
                      {item ? <DietaryMark kind={item.dietaryMark} className="mt-0.5" /> : null}
                      <div>
                        <p className="font-medium">
                          {item?.name ?? "A dish that is no longer on the menu"}
                        </p>
                        {variant && item && item.variants.length > 1 ? (
                          <p className="text-sm text-text-muted">{variant.name}</p>
                        ) : null}
                        {extras.length > 0 ? (
                          <p className="text-sm text-text-muted">
                            {extras.map((m) => m.name).join(", ")}
                          </p>
                        ) : null}
                        {e.note ? <p className="text-sm text-text-muted">Note: {e.note}</p> : null}
                      </div>
                    </div>
                    {priced ? (
                      <MoneyText paise={priced.lineAmountPaise} trimZeroDecimals className="shrink-0" />
                    ) : null}
                  </div>
                  {issue ? (
                    <p role="alert" className="text-sm text-danger">
                      {issue} Remove it to continue.
                    </p>
                  ) : null}
                  <QtyStepper
                    value={e.quantity}
                    min={0}
                    max={20}
                    removable
                    itemName={item?.name}
                    onChange={(q) => dispatch({ type: "setQuantity", id: e.id, quantity: q })}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {entries.length > 0 ? (
        <dl className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
          <Row label="Subtotal" paise={estimate.totals.subtotalPaise} />
          {estimate.totals.serviceChargePaise > 0 ? (
            <Row label="Service charge" paise={estimate.totals.serviceChargePaise} />
          ) : null}
          {!menu.pricesIncludeTax && estimate.totals.taxPaise > 0 ? (
            <Row label="Taxes" paise={estimate.totals.taxPaise} />
          ) : null}
          {estimate.totals.roundOffPaise !== 0 ? (
            <Row label="Round off" paise={estimate.totals.roundOffPaise} />
          ) : null}
          <Row label="Total" paise={estimate.totals.totalPaise} strong />
        </dl>
      ) : null}

      {error ? (
        <Alert tone="danger" aria-live="assertive">
          {error}
        </Alert>
      ) : null}

      <Button size="lg" disabled={!ready || submitting} onClick={() => void place()}>
        {submitting ? "Sending…" : "Place order"}
      </Button>
      {!ready && entries.length > 0 && needsTable && !chosenTable ? (
        <p className="text-center text-sm text-text-muted">Choose a table to place the order.</p>
      ) : null}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="min-w-0 overflow-hidden rounded-(--card-radius) border border-border bg-surface">
        <MenuBrowser
          menu={menu}
          mode="order"
          onSelectItem={setSelected}
          onQuickAdd={quickAdd}
          quantities={quantities}
        />
      </div>

      <aside
        aria-label="Order"
        className="hidden rounded-(--card-radius) border border-border bg-surface p-4 lg:sticky lg:top-4 lg:block lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto"
      >
        {panel}
      </aside>

      {count > 0 ? (
        <div className="pointer-events-none sticky bottom-0 z-20 pb-safe lg:hidden">
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            className="pointer-events-auto flex min-h-14 w-full items-center justify-between gap-3 rounded-full bg-primary py-2 pr-5 pl-2 text-lg font-semibold text-on-primary shadow-overlay transition-transform duration-(--duration-fast) active:scale-[0.98]"
          >
            <span className="flex items-center gap-3">
              <span className="relative flex size-10 items-center justify-center rounded-full bg-on-primary text-primary">
                <ShoppingBag className="size-5" aria-hidden="true" />
                <span className="absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold text-on-primary ring-2 ring-on-primary">
                  {count}
                </span>
              </span>
              <span>{formatInr(estimate.totals.subtotalPaise, { trimZeroDecimals: true })}</span>
            </span>
            <span>View order</span>
          </button>
        </div>
      ) : null}

      <ItemSheet
        item={selected}
        menu={menu}
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
        orderable
        onAdd={add}
      />

      <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent side="bottom" className="mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 pr-10">
              <SheetTitle className="text-2xl font-semibold">New order</SheetTitle>
              <SheetDescription className="text-text-muted">
                Check it, then send it to the kitchen.
              </SheetDescription>
            </div>
            {panel}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={placed !== null} onOpenChange={(o) => !o && startNext()}>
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
                {placed.tokenNumber !== null
                  ? placed.tokenNumber
                  : String(placed.orderNumber).padStart(3, "0")}
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button asChild variant="outline">
              <Link href="/app/orders">Back to orders</Link>
            </Button>
            <Button onClick={startNext}>New order</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Row({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between", strong && "text-base font-semibold")}>
      <dt className={strong ? undefined : "text-text-muted"}>{label}</dt>
      <dd>
        <MoneyText paise={paise} trimZeroDecimals />
      </dd>
    </div>
  );
}
