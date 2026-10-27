"use client";

import * as React from "react";
import { useId, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  NAME_ERROR,
  PHONE_ERROR,
  counterCustomerSchema,
  customerSchema,
  phoneOnlySchema,
} from "@/modules/orders/client";

/**
 * "Who is ordering?" (UX_4.5.2). Asked once, after the first tap on Place order, never while browsing. The number is kept as
 * unverified contact detail; no code is sent. There is no marketing box and nothing is pre-ticked.
 *
 * After "Continue with Google" the name already came from the account, so `signedInName` is set and only the number is asked.
 */
export function CustomerSheet({
  open,
  onOpenChange,
  onSubmit,
  busy,
  serverErrors,
  signedInName = null,
  phoneOptional = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (customer: { name?: string; phone: string }) => void;
  busy: boolean;
  serverErrors?: { name?: string; phone?: string };
  signedInName?: string | null;
  /** At the counter nobody has time to type a number, so it may be left empty (counter-service.md D9). */
  phoneOptional?: boolean;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const shown = { ...serverErrors, ...errors };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (signedInName) {
      const parsed = phoneOnlySchema.safeParse({ phone });
      if (!parsed.success && !(phoneOptional && phone.trim() === "")) {
        setErrors({ phone: PHONE_ERROR });
        return;
      }
      setErrors({});
      onSubmit({ phone: phone.trim() });
      return;
    }
    const parsed = (phoneOptional ? counterCustomerSchema : customerSchema).safeParse({ name, phone: phone.trim() });
    if (!parsed.success) {
      const next: { name?: string; phone?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "name") next.name = NAME_ERROR;
        if (issue.path[0] === "phone") next.phone = PHONE_ERROR;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    onSubmit({ name: parsed.data.name, phone: phone.trim() });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto w-full max-w-xl">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1 pr-10">
            <SheetTitle className="text-2xl font-semibold">
              {signedInName ? "Your mobile number" : "Who is ordering?"}
            </SheetTitle>
            <SheetDescription className="text-base text-text-muted">
              {signedInName ? `Ordering as ${signedInName}. ` : ""}
              {phoneOptional
                ? "We call your name or token when your order is ready. Your mobile number is optional."
                : "We use your number so the restaurant can reach you about this order."}
            </SheetDescription>
          </div>
          {signedInName ? null : (
            <Field label="Your name" htmlFor={`${id}-name`} error={shown.name}>
              <input
                id={`${id}-name`}
                name="name"
                type="text"
                autoComplete="name"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={shown.name ? true : undefined}
                className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base aria-invalid:border-danger"
              />
            </Field>
          )}
          <Field label={phoneOptional ? "Mobile number (optional)" : "Mobile number"} htmlFor={`${id}-phone`} error={shown.phone}>
            <div className="flex items-stretch">
              <span
                className="inline-flex items-center rounded-l-(--input-radius) border border-r-0 border-border-strong bg-surface-sunken px-3 text-base text-text-muted"
                aria-hidden="true"
              >
                +91
              </span>
              <input
                id={`${id}-phone`}
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                maxLength={20}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-invalid={shown.phone ? true : undefined}
                aria-describedby={`${id}-phone-note`}
                className="h-(--input-height) min-w-0 flex-1 rounded-r-(--input-radius) border border-border-strong bg-surface px-3 text-base aria-invalid:border-danger"
              />
            </div>
          </Field>
          <p id={`${id}-phone-note`} className="text-sm text-text-muted">
            Read how we handle your details in the{" "}
            <Link href="/privacy" target="_blank" className="underline underline-offset-4">
              privacy notice
            </Link>
            .
          </p>
          <Button
            type="submit"
            size="lg"
            disabled={busy}
            className="bg-restaurant-accent text-restaurant-on-accent hover:opacity-90"
          >
            {busy ? "Placing your order…" : "Continue"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
