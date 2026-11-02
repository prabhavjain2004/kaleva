"use client";

import { useT } from "@/components/public/locale-context";
import * as React from "react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Armchair, Bell, Check, Receipt, ShoppingBag, Store } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ConnectionBanner, type ConnectionState } from "@/components/shared/connection-banner";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { QtyStepper } from "@/components/shared/qty-stepper";
import { IDLE, type ActionState } from "@/lib/http/action";
import { formatInr } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { cn } from "@/lib/cn";
import { priceCart } from "@/modules/pricing";
import { orderSentCopy, type OrderView, type SessionTracking } from "@/modules/orders/client";
import type { PublicMenu } from "@/modules/publicsite/client";
import {
  cartReducer,
  itemCount,
  loadCart,
  saveCart,
  toPricingCart,
  type CartEntry,
} from "./cart-state";
import { CustomerSheet } from "./customer-sheet";
import { CustomerSignInSheet, RESUME_ORDER_KEY } from "./customer-sign-in-sheet";
import { ItemSheet } from "./item-sheet";
import { MenuBrowser } from "./menu-browser";
import { OrderSlip, OrdersView, orderNumberText } from "./orders-view";

type Item = PublicMenu["items"][number];
type View = "menu" | "orders" | "sent";
type ApiError = {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string[]>;
    details?: { reason?: string; issues?: { code: string; lineIndex?: number; message: string }[] };
  };
};

const POLL_MS = 5000;

function newKey(): string {
  return `cart-${crypto.randomUUID()}`;
}

/**
 * The table menu with ordering (UX_4.4, UX_4.7, UX_4.8). One screen with two views, the menu and "Your orders". It never trusts
 * itself on prices: the estimate comes from the shared pricing function, the server decides, and a changed price or a sold-out
 * dish is shown on its line instead of being fixed silently. A retried request carries the same key, so a weak connection can
 * never place an order twice.
 */
export function TableApp({
  token,
  testMode,
  table,
  counter,
  brand,
  outlet,
  menu,
  ordering,
  signIn,
  languageSwitcher,
}: {
  /** The language buttons, drawn on the header. */
  languageSwitcher?: React.ReactNode;
  token: string;
  testMode: boolean;
  table: { id: string; label: string };
  /** The Counter QR: no table, no waiter, no shared bill. Each order is the guest's own and is called by a small token. */
  counter: boolean;
  brand: { name: string; handle: string };
  outlet: { name: string; timezone: string };
  menu: PublicMenu;
  ordering: { open: boolean; reason: "closed" | "off" | null };
  /** Whether placing the first order needs Google, who is signed in (if anyone), and the action that starts Google. */
  signIn: {
    enabled: boolean;
    customerName: string | null;
    action: (previous: ActionState, formData: FormData) => Promise<ActionState>;
    /** A returning guest the restaurant knows (issue #76): shown a welcome and their points, with a way to be forgotten. */
    welcome?: { name: string; points: number | null } | null;
    forgetAction?: (previous: ActionState, formData: FormData) => Promise<ActionState>;
  };
}) {
  const router = useRouter();
  const t = useT();
  const [entries, dispatch] = useReducer(cartReducer, [] as CartEntry[]);
  const hydrated = useRef(false);
  const [view, setView] = useState<View>("menu");
  const [selected, setSelected] = useState<Item | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [latestTracking, setTracking] = useState<SessionTracking | null>(null);
  // The settled table the guest chose to leave behind with "Order again". Keyed by its close time, so a later settlement
  // shows the thank-you again.
  const [leftClosed, setLeftClosed] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const [connection, setConnection] = useState<ConnectionState>("online");
  const [submitting, setSubmitting] = useState(false);
  const [stillTrying, setStillTrying] = useState(false);
  const [lineIssues, setLineIssues] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [customerErrors, setCustomerErrors] = useState<{ name?: string; phone?: string }>({});
  const [lastOrder, setLastOrder] = useState<OrderView | null>(null);
  const [pausedByServer, setPausedByServer] = useState(false);
  const [callWaiterStatus, setCallWaiterStatus] = useState<string | null>(null);
  const [requestBillStatus, setRequestBillStatus] = useState<string | null>(null);
  const attemptKey = useRef<string | null>(null);
  const entered = useRef<Promise<boolean> | null>(null);

  const handleCallWaiter = async () => {
    setCallWaiterStatus(t("status.callingWaiter"));
    try {
      const res = await fetch("/api/session/call-waiter", { method: "POST" });
      if (res.ok) {
        setCallWaiterStatus(t("status.waiterCalled"));
        setTimeout(() => setCallWaiterStatus(null), 4000);
      } else {
        setCallWaiterStatus(t("status.couldNot"));
        setTimeout(() => setCallWaiterStatus(null), 3000);
      }
    } catch {
      setCallWaiterStatus("Error");
      setTimeout(() => setCallWaiterStatus(null), 3000);
    }
  };

  const handleRequestBill = async () => {
    setRequestBillStatus("Requesting...");
    try {
      const res = await fetch("/api/session/request-bill", { method: "POST" });
      if (res.ok) {
        setRequestBillStatus(t("status.billRequested"));
        await refreshTracking();
      } else {
        setRequestBillStatus("Could not request");
        setTimeout(() => setRequestBillStatus(null), 3000);
      }
    } catch {
      setRequestBillStatus("Error");
      setTimeout(() => setRequestBillStatus(null), 3000);
    }
  };

  /* ---------- Entering the table, the cart backup, and tracking ---------- */

  const enter = useCallback((): Promise<boolean> => {
    entered.current ??= fetch("/api/table/enter", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, test: testMode }),
    })
      .then((r) => r.ok)
      .catch(() => false);
    return entered.current;
  }, [token, testMode]);

  const refreshTracking = useCallback(async () => {
    try {
      await enter();
      const res = await fetch("/api/session/orders", { cache: "no-store" });
      if (!res.ok) throw new Error("tracking failed");
      setTracking((await res.json()) as SessionTracking);
      setNowMs(Date.now());
      setConnection("online");
    } catch {
      setConnection(navigator.onLine ? "reconnecting" : "offline");
    }
  }, [enter]);

  useEffect(() => {
    dispatch({ type: "replace", entries: loadCart(table.id) });
    hydrated.current = true;
  }, [table.id]);

  useEffect(() => {
    // Back from Google with a cart waiting: open it so the next tap places the order.
    if (!signIn.customerName) return;
    let waiting = false;
    try {
      waiting = window.sessionStorage.getItem(RESUME_ORDER_KEY) === table.id;
      if (waiting) window.sessionStorage.removeItem(RESUME_ORDER_KEY);
    } catch {
      // Storage can be refused; the cart bar is still there.
    }
    if (!waiting) return;
    const open = window.setTimeout(() => setCartOpen(true), 0);
    return () => window.clearTimeout(open);
  }, [signIn.customerName, table.id]);

  useEffect(() => {
    if (hydrated.current) saveCart(table.id, entries);
    // Any change to the cart is a new request: the next attempt gets a new key.
    attemptKey.current = null;
  }, [entries, table.id]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refreshTracking();
    };
    // The first look happens right away, then every few seconds while the screen is showing.
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, POLL_MS);
    const offline = () => setConnection("offline");
    const online = () => {
      setConnection("reconnecting");
      void refreshTracking();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refreshTracking]);

  /* ---------- Estimate ---------- */

  const estimate = useMemo(
    () =>
      priceCart(
        toPricingCart(entries),
        { items: menu.items },
        {
          timezone: menu.timezone,
          open: ordering.open,
          orderingEnabled: true,
          tableEnabled: true,
          pricesIncludeTax: menu.pricesIncludeTax,
          serviceChargeBps: menu.serviceCharge.bps,
          serviceChargeTaxable: menu.serviceCharge.taxable,
        },
        new Date(),
      ),
    [entries, menu, ordering.open],
  );
  const itemsById = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu.items]);
  const quantities = useMemo(() => {
    const q: Record<string, number> = {};
    for (const e of entries) q[e.itemId] = (q[e.itemId] ?? 0) + e.quantity;
    return q;
  }, [entries]);

  // A guest who left a settled table behind sees a fresh table: the old orders belong to the closed session.
  const tracking =
    latestTracking?.state === "closed" && leftClosed === (latestTracking.closedAt ?? "")
      ? null
      : latestTracking;
  const closedTable = tracking?.state === "closed";
  const paused = pausedByServer || tracking?.state === "bill_requested";
  const canOrder = ordering.open && !paused && !closedTable;
  const people = tracking?.peopleOrdering ?? 0;
  const count = itemCount(entries);

  /* ---------- Placing the order ---------- */

  const add = (entry: Omit<CartEntry, "id">) => {
    dispatch({ type: "add", entry });
    setLineIssues({});
    setGeneralError(null);
  };
  const quickAdd = (item: Item) => {
    const variant = item.variants.find((v) => v.available) ?? item.variants[0];
    if (variant)
      add({ itemId: item.id, variantId: variant.id, quantity: 1, modifierIds: [], note: "" });
  };

  async function postOrder(customer?: { name?: string; phone: string }): Promise<void> {
    const key = (attemptKey.current ??= newKey());
    const body = {
      cart: {
        lines: toPricingCart(entries).lines.map((l, i) => {
          const priced = estimate.lines.find((p) => p.lineIndex === i);
          return { ...l, ...(priced ? { expectedUnitPaise: priced.unitTotalPaise } : {}) };
        }),
      },
      ...(customer ? { customer } : {}),
    };
    let res: Response | null = null;
    for (const wait of [0, 1200, 3000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        res = await fetch("/api/orders", {
          method: "POST",
          headers: { "content-type": "application/json", "idempotency-key": key },
          body: JSON.stringify(body),
        });
        // Only a failure of the network or the server is retried; the same key keeps it safe.
        if (res.status < 500) break;
      } catch {
        res = null;
      }
      setStillTrying(true);
    }
    setStillTrying(false);
    if (!res) {
      setGeneralError(
        "We could not reach the restaurant. Your order is safe in your cart. Check your connection and try again.",
      );
      return;
    }
    if (res.ok) {
      const done = (await res.json()) as { order: OrderView };
      dispatch({ type: "clear" });
      attemptKey.current = null;
      setLastOrder(done.order);
      setCartOpen(false);
      setCustomerOpen(false);
      setView("sent");
      void refreshTracking();
      return;
    }
    const failure = (await res.json().catch(() => null)) as ApiError | null;
    const err = failure?.error;
    if (err?.code === "not_found" || err?.details?.reason === "table_context_missing") {
      entered.current = null;
      setGeneralError(
        counter
          ? "This page timed out. Scan the QR code at the counter again."
          : "Your table session ended. Scan the code on your table again.",
      );
      return;
    }
    if (err?.details?.reason === "sign_in_required") {
      setCartOpen(false);
      setSignInOpen(true);
      return;
    }
    if (err?.details?.reason === "customer_required") {
      setCustomerErrors({ name: err.fields?.["name"]?.[0], phone: err.fields?.["phone"]?.[0] });
      setCustomerOpen(true);
      return;
    }
    if (err?.details?.reason === "bill_requested") {
      setPausedByServer(true);
      setGeneralError(err.message);
      return;
    }
    const issues = err?.details?.issues ?? [];
    if (issues.length > 0) {
      const perLine: Record<string, string> = {};
      const whole: string[] = [];
      for (const issue of issues) {
        const entry = issue.lineIndex !== undefined ? entries[issue.lineIndex] : undefined;
        if (entry) perLine[entry.id] ??= issue.message;
        else whole.push(issue.message);
      }
      setLineIssues(perLine);
      setGeneralError(
        whole[0] ??
          (Object.keys(perLine).length > 0 ? "Some dishes in your order need attention." : null),
      );
      if (issues.some((i) => i.code === "price_changed" || i.code === "item_unknown"))
        router.refresh();
      return;
    }
    setGeneralError(err?.message ?? "Something went wrong. Try again.");
  }

  const place = async (customer?: { name?: string; phone: string }) => {
    if (submitting) return;
    setSubmitting(true);
    setGeneralError(null);
    setLineIssues({});
    setCustomerErrors({});
    try {
      await postOrder(customer);
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------- Screens ---------- */

  const status = !ordering.open
    ? t("banner.closed")
    : paused
      ? t("banner.paused")
      : people >= 2 && !counter
        ? t("banner.people", { table: table.label, count: people })
        : t("banner.canOrder");

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col bg-bg">
      <ConnectionBanner state={connection} onRetry={() => void refreshTracking()} />
      <header className="hero-accent rounded-b-[28px] px-5 pt-4 pb-12 text-restaurant-on-accent">
        <div className="relative flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-sm font-medium tracking-wide uppercase opacity-90">
              {outlet.name}
            </p>
            {languageSwitcher}
          </div>
          <h1
            className="text-4xl leading-[1.1] font-semibold break-words"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            {brand.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-restaurant-on-accent px-3.5 text-base font-semibold text-restaurant-accent">
              {counter ? (
                <Store className="size-4" aria-hidden="true" />
              ) : (
                <Armchair className="size-4" aria-hidden="true" />
              )}
              {counter ? "Order at the counter" : table.label}
            </span>
            <span
              role="status"
              className="inline-flex min-h-9 items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--color-restaurant-on-accent)_16%,transparent)] px-3.5 text-base"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 rounded-full bg-restaurant-on-accent",
                  canOrder ? "" : "opacity-50",
                )}
              />
              {status}
            </span>
          </div>
          {signIn.welcome ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-base">
              <p>
                <span className="font-semibold">{t("guest.welcomeBack", { name: signIn.welcome.name })}</span>
                {signIn.welcome.points !== null ? (
                  <span className="ml-2 opacity-90">{t("guest.points", { points: String(signIn.welcome.points) })}</span>
                ) : null}
              </p>
              {signIn.forgetAction ? (
                <button
                  type="button"
                  onClick={() => {
                    const fd = new FormData();
                    fd.set("token", token);
                    void signIn.forgetAction!(IDLE, fd).then(() => router.refresh());
                  }}
                  className="min-h-11 rounded-full px-3 text-sm underline underline-offset-2"
                >
                  {t("guest.forgetMe")}
                </button>
              ) : null}
            </div>
          ) : null}
          {testMode ? (
            <p className="text-sm font-medium">Test order. It will not count in your reports.</p>
          ) : null}
        </div>
      </header>

      {closedTable ? (
        <ThankYou
          counter={counter}
          brand={brand}
          receiptPath={tracking?.receiptPath ?? null}
          canOrder={ordering.open}
          onOrderAgain={() => {
            setLeftClosed(tracking?.closedAt ?? "");
            setView("menu");
          }}
        />
      ) : (
        <>
          <div
            role="tablist"
            aria-label={t("menu.tab.label")}
            className="relative z-10 mx-4 -mt-6 grid grid-cols-2 gap-1 rounded-full border border-border bg-surface p-1 shadow-float"
          >
            {(
              [
                ["menu", t("menu.tab.menu")],
                [
                  "orders",
                  `${t("menu.tab.orders")}${tracking && tracking.orders.length > 0 ? ` (${tracking.orders.length})` : ""}`,
                ],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={view === value || (view === "sent" && value === "orders")}
                onClick={() => setView(value)}
                className={cn(
                  "min-h-11 rounded-full px-3 text-base font-medium transition-colors duration-(--duration-fast)",
                  view === value || (view === "sent" && value === "orders")
                    ? "bg-restaurant-accent text-restaurant-on-accent"
                    : "text-text-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {view === "menu" ? (
            <MenuBrowser
              menu={menu}
              mode="order"
              ordersOpen={canOrder}
              onSelectItem={setSelected}
              onQuickAdd={quickAdd}
              quantities={quantities}
            />
          ) : null}
          {view === "orders" ? (
            <OrdersView
              tracking={tracking}
              nowMs={nowMs}
              timezone={outlet.timezone}
              tableLabel={table.label}
              canOrder={canOrder}
              allowAddMore={!counter}
              onAddMore={() => setView("menu")}
              actions={
                // No waiter and no shared bill at the counter: the guest collects and pays there.
                counter ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCallWaiter}
                    disabled={Boolean(callWaiterStatus)}
                  >
                    <Bell className="size-4" aria-hidden="true" />
                    {callWaiterStatus ?? t("action.callWaiter")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRequestBill}
                    disabled={paused || Boolean(requestBillStatus)}
                  >
                    <Receipt className="size-4" aria-hidden="true" />
                    {paused ? t("status.billRequested") : (requestBillStatus ?? t("action.requestBill"))}
                  </Button>
                </div>
                )
              }
            />
          ) : null}
          {view === "sent" && lastOrder ? (
            <OrderSent
              counter={counter}
              order={lastOrder}
              table={table.label}
              timezone={outlet.timezone}
              onMore={() => setView("menu")}
              onOrders={() => setView("orders")}
            />
          ) : null}
        </>
      )}

      {view === "menu" && canOrder && count > 0 ? (
        <div className="pointer-events-none sticky bottom-0 z-20 px-4 pt-6 pb-safe">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="animate-pop pointer-events-auto flex min-h-14 w-full items-center justify-between gap-3 rounded-full bg-restaurant-accent py-2 pr-5 pl-2 text-lg font-semibold text-restaurant-on-accent shadow-overlay transition-transform duration-(--duration-fast) active:scale-[0.98]"
          >
            <span className="flex items-center gap-3">
              <span
                key={count}
                className="animate-bump relative flex size-10 items-center justify-center rounded-full bg-restaurant-on-accent text-restaurant-accent"
              >
                <ShoppingBag className="size-5" aria-hidden="true" />
                <span className="absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-restaurant-accent px-1 text-xs font-bold text-restaurant-on-accent ring-2 ring-restaurant-on-accent">
                  {count}
                </span>
              </span>
              <span className="flex flex-col items-start leading-tight">
                <span>{formatInr(estimate.totals.subtotalPaise, { trimZeroDecimals: true })}</span>
                <span className="text-sm font-normal opacity-90">
                  {count} {count === 1 ? "item" : "items"}
                </span>
              </span>
            </span>
            <span>{t("action.viewOrder")}</span>
          </button>
        </div>
      ) : null}

      <footer className="px-4 py-6 text-center text-sm text-text-muted">Powered by Kaleva</footer>

      <ItemSheet
        item={selected}
        menu={menu}
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
        orderable={canOrder}
        onAdd={add}
      />

      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto"
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 pr-10">
              <SheetTitle className="text-2xl font-semibold">{t("cart.title")}</SheetTitle>
              <SheetDescription className="text-text-muted">
                Check it, then send it to the restaurant.
              </SheetDescription>
            </div>
            {entries.length === 0 ? (
              <p className="py-6 text-center text-text-muted">
                Your order is empty. Add a dish from the menu.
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
                  const issue =
                    lineIssues[e.id] ?? estimate.issues.find((i) => i.lineIndex === index)?.message;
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
                            {e.note ? (
                              <p className="text-sm text-text-muted">Note: {e.note}</p>
                            ) : null}
                          </div>
                        </div>
                        {priced ? (
                          <MoneyText
                            paise={priced.lineAmountPaise}
                            trimZeroDecimals
                            className="shrink-0"
                          />
                        ) : null}
                      </div>
                      {issue ? (
                        <p role="alert" className="text-sm text-danger">
                          {issue}{" "}
                          {issue.includes("sold out") || issue.includes("not on the menu")
                            ? "Remove it to continue."
                            : ""}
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
            {entries.length > 0 ? (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <dl className="flex flex-col gap-1">
                  <Row label={t("cart.subtotal")} paise={estimate.totals.subtotalPaise} />
                  {estimate.totals.serviceChargePaise > 0 ? (
                    <Row label={t("cart.serviceCharge")} paise={estimate.totals.serviceChargePaise} />
                  ) : null}
                  {!menu.pricesIncludeTax && estimate.totals.taxPaise > 0 ? (
                    <Row label={t("cart.taxes")} paise={estimate.totals.taxPaise} />
                  ) : null}
                  {estimate.totals.roundOffPaise !== 0 ? (
                    <Row label={t("cart.roundOff")} paise={estimate.totals.roundOffPaise} />
                  ) : null}
                  <Row label={t("cart.total")} paise={estimate.totals.totalPaise} strong />
                </dl>
                <p className="text-sm text-text-muted">
                  {menu.pricesIncludeTax ? t("cart.taxesIncluded") : t("cart.taxesAdded")} The
                  restaurant confirms the final price.
                  {counter ? " You pay at the counter when you collect your order." : ""}
                </p>
              </div>
            ) : null}
            {generalError ? (
              <Alert tone="danger" aria-live="assertive">
                {generalError}
              </Alert>
            ) : null}
            <Button
              size="lg"
              disabled={submitting || entries.length === 0 || !canOrder}
              onClick={() => void place()}
              className="bg-restaurant-accent text-restaurant-on-accent hover:opacity-90"
            >
              {submitting ? (stillTrying ? t("cart.stillTrying") : t("cart.placing")) : t("cart.placeOrder")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <CustomerSignInSheet
        open={signInOpen}
        onOpenChange={setSignInOpen}
        action={signIn.action}
        token={token}
        testMode={testMode}
        tableId={table.id}
      />

      <CustomerSheet
        open={customerOpen}
        onOpenChange={setCustomerOpen}
        busy={submitting}
        serverErrors={customerErrors}
        signedInName={signIn.enabled ? signIn.customerName : null}
        phoneOptional={counter}
        onSubmit={(c) => {
          void place(c);
        }}
      />
    </div>
  );
}

function Row({ label, paise, strong = false }: { label: string; paise: number; strong?: boolean }) {
  return (
    <div
      className={cn("flex items-center justify-between gap-3", strong && "text-lg font-semibold")}
    >
      <dt>{label}</dt>
      <dd>
        <MoneyText paise={paise} trimZeroDecimals />
      </dd>
    </div>
  );
}

/** "Sent to the restaurant" or "Order received" on a ticket slip (UX_4.7.6). */
function OrderSent({
  counter,
  order,
  table,
  timezone,
  onMore,
  onOrders,
}: {
  counter: boolean;
  order: OrderView;
  table: string;
  timezone: string;
  onMore: () => void;
  onOrders: () => void;
}) {
  const copy = orderSentCopy(order.confirmationRequired);
  if (counter && order.tokenNumber !== null) {
    // The token is the whole point of this screen: it is what the guest is called by (counter-service.md D4).
    return (
      <div className="flex flex-col gap-4 px-4 py-6" role="status">
        <div className="flex flex-col items-center gap-1 rounded-(--card-radius) border border-border bg-surface px-4 py-8 text-center">
          <p className="flex items-center gap-2 text-lg font-semibold">
            <Check className="size-5 text-success" aria-hidden="true" />
            Order received
          </p>
          <p className="text-text-muted">Your token</p>
          <p className="font-mono text-8xl leading-none font-bold tracking-tight" aria-label={`Token ${order.tokenNumber}`}>
            {order.tokenNumber}
          </p>
          <p className="max-w-prose pt-2 text-text-muted">
            We are making it now. Come to the counter when your token is called, and pay there.
          </p>
        </div>
        <OrderSlip order={order} timezone={timezone} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onOrders}>
            See your order
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 px-4 py-6" role="status">
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-2xl font-semibold">
          <Check className="size-6 text-success" aria-hidden="true" />
          {copy.heading}
        </h2>
        <p className="text-text-muted">{copy.body}</p>
      </div>
      <OrderSlip order={order} timezone={timezone} tableLabel={table} />
      <p className="text-sm text-text-muted">
        Order <span className="font-mono">#{orderNumberText(order.orderNumber)}</span> at{" "}
        {formatInZone(new Date(order.placedAt), timezone, { hour: "numeric", minute: "2-digit" })}.
        Keep this number to hand if you ask your server about it.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={onMore}
          className="bg-restaurant-accent text-restaurant-on-accent hover:opacity-90"
        >
          Add more items
        </Button>
        <Button variant="outline" onClick={onOrders}>
          See your orders
        </Button>
      </div>
    </div>
  );
}

/**
 * The screen after the bill is paid (UX_4.8.7). It is not a dead end: a guest who wants more can order again, which starts a
 * new session at the table and asks for their name and number like any first order.
 */
function ThankYou({
  counter,
  brand,
  receiptPath,
  canOrder,
  onOrderAgain,
}: {
  counter: boolean;
  brand: { name: string; handle: string };
  receiptPath: string | null;
  canOrder: boolean;
  onOrderAgain: () => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center" role="status">
      <h2 className="text-2xl font-semibold">
        {counter ? t("thanks.ordering", { name: brand.name }) : t("thanks.dining", { name: brand.name })}
      </h2>
      <p className="max-w-prose text-text-muted">
        {counter ? t("thanks.collected") : t("thanks.settled")}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {canOrder ? (
          <Button
            onClick={onOrderAgain}
            className="bg-restaurant-accent text-restaurant-on-accent hover:opacity-90"
          >
            {t("thanks.orderAgain")}
          </Button>
        ) : null}
        {receiptPath ? (
          <Button asChild variant="outline">
            <Link href={receiptPath}>{t("thanks.viewReceipt")}</Link>
          </Button>
        ) : null}
        {brand.handle ? (
          <Button asChild variant="outline">
            <Link href={`/${brand.handle}`}>{t("thanks.restaurantPage")}</Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
