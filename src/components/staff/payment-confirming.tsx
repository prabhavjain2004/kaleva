"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";

const EVERY_MS = 3000;
const GIVE_UP_AFTER = 20;

/**
 * Shown after the owner comes back from the payment window. The plan changes only when Razorpay's signed message reaches the
 * server, which usually takes a few seconds, so this page asks the server again every few seconds until it has. It never shows
 * the plan as paid on its own.
 */
export function PaymentConfirming() {
  const router = useRouter();
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (tries >= GIVE_UP_AFTER) return;
    const timer = setTimeout(() => {
      setTries((n) => n + 1);
      router.refresh();
    }, EVERY_MS);
    return () => clearTimeout(timer);
  }, [tries, router]);

  if (tries >= GIVE_UP_AFTER) {
    return (
      <Alert tone="warning" title="Still waiting for the bank">
        Your payment has not been confirmed yet. If money left your account, it will show here once the bank confirms it. Please do not
        pay again. If this stays the same after a few minutes, contact us at info@nexgenfc.tech with the time of the payment.
      </Alert>
    );
  }
  return (
    <Alert tone="info" title="Confirming your payment">
      This usually takes a few seconds. You do not need to do anything or pay again.
    </Alert>
  );
}
