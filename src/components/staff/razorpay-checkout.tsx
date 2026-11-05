"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/money";

type RazorpayResponse = { error?: { description?: string } };
type RazorpayInstance = { open(): void; on(event: string, handler: (response: RazorpayResponse) => void): void };

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

function loadCheckoutScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Could not load the payment form.")));
    if (!existing) {
      script.src = SCRIPT_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

/** The accent colour the checkout popup uses, read from the app's own colour token so it matches. */
function accent(): string | undefined {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : undefined;
}

/**
 * The browser keeps the security rules (Content-Security-Policy) of the page it first loaded, not of the page it was moved to
 * without a fresh load. Razorpay's window is allowed only by the pay page's own rules, so when this page was reached by a move
 * inside the app (pressing Pay, the back button) it must be loaded afresh once, or the browser blocks Razorpay's frame.
 * `loadedUrl` is the address the document was first loaded from; the current address is `currentPath`.
 */
export function needsFullLoad(loadedUrl: string | undefined, currentPath: string): boolean {
  if (!loadedUrl) return false;
  try {
    return new URL(loadedUrl, "https://placeholder.invalid").pathname !== currentPath;
  } catch {
    return false;
  }
}

export type CheckoutTarget =
  /** A one-time payment: an order the server made for this amount. */
  | { kind: "order"; orderId: string; amountPaise: number }
  /** Autopay: a subscription the server made. The mandate is approved in the popup. */
  | { kind: "subscription"; subscriptionId: string; amountPaise: number };

/**
 * Opens Razorpay's checkout for a payment or an autopay set-up the server has already made. Nothing here moves money or changes the
 * plan: the popup's "success" call only sends the owner back to their plan, where the screen waits for Razorpay's signed message
 * to the server. The amount shown is the one the server stored, never one typed here.
 */
export function RazorpayCheckout({
  keyId,
  target,
  title,
  description,
  prefill,
  doneHref,
  backHref,
}: {
  keyId: string;
  target: CheckoutTarget;
  title: string;
  description: string;
  prefill: { name: string; email: string };
  doneHref: string;
  backHref: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "open" | "closed" | "error">("loading");
  const [note, setNote] = useState<string | null>(null);
  const opened = useRef(false);

  const open = useCallback(() => {
    if (!window.Razorpay) return;
    setNote(null);
    const base = {
      key: keyId,
      name: "Kaleva",
      description,
      prefill,
      theme: { color: accent() },
      handler: () => router.replace(doneHref),
      modal: { ondismiss: () => setState("closed") },
    };
    const options =
      target.kind === "order"
        ? { ...base, order_id: target.orderId, amount: target.amountPaise, currency: "INR" }
        : { ...base, subscription_id: target.subscriptionId, recurring: true };
    const checkout = new window.Razorpay(options);
    checkout.on("payment.failed", (response) => {
      setNote(response.error?.description ?? "The payment did not go through. You can try again.");
    });
    setState("open");
    checkout.open();
  }, [keyId, description, prefill, router, doneHref, target]);

  useEffect(() => {
    const first = performance.getEntriesByType("navigation")[0];
    if (needsFullLoad(first?.name, window.location.pathname)) {
      window.location.reload();
      return;
    }
    let alive = true;
    loadCheckoutScript()
      .then(() => {
        if (!alive) return;
        setState("ready");
        // Open once on arrival. If a browser or an extension stops it, the button below opens it.
        if (!opened.current) {
          opened.current = true;
          open();
        }
      })
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
    };
    // The popup is opened once per visit. `open` changes with its inputs, so it is not a dependency here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6 rounded-(--card-radius) border border-border bg-surface p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold">{title}</h1>
        <p className="text-text-muted">{description}</p>
      </div>
      <p className="font-display text-4xl font-bold tabular">{formatPaise(target.amountPaise, { trimZeroDecimals: true })}</p>

      <div aria-live="polite" className="flex flex-col gap-3">
        {state === "loading" ? <p className="text-text-muted">Opening the secure payment form.</p> : null}
        {state === "open" ? (
          <p className="text-text-muted">Complete the payment in the Razorpay window. Please do not close this page.</p>
        ) : null}
        {state === "closed" ? <p className="text-text-muted">The payment window was closed. You have not been charged.</p> : null}
        {state === "error" ? (
          <p className="text-danger">We could not load the payment form. Check your connection and try again.</p>
        ) : null}
        {note ? <p className="text-danger">{note}</p> : null}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button onClick={open} disabled={state === "loading" || state === "error" || state === "open"} size="lg">
          {target.kind === "order" ? "Pay now" : "Set up autopay"}
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link href={backHref}>Back to your plan</Link>
        </Button>
      </div>
      <p className="text-sm text-text-muted">Payments are handled by Razorpay. Kaleva never sees your card or UPI details.</p>
    </div>
  );
}
