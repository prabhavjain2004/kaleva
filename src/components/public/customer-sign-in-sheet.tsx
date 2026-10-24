"use client";

import { useActionState } from "react";
import Link from "next/link";
import { GoogleMark } from "@/components/auth/google-button";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** The cart waits in the browser while the customer is away at Google; this flag tells the menu to reopen it on return. */
export const RESUME_ORDER_KEY = "kaleva-resume-order";

/**
 * "Sign in to place your order" (UX_4.5.2). Shown when the customer taps Place order for the first time at a table, never while
 * browsing. Google is the only way in. The cart is kept, and the menu opens it again when they come back.
 */
export function CustomerSignInSheet({
  open,
  onOpenChange,
  action,
  token,
  testMode,
  tableId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: Action;
  token: string;
  testMode: boolean;
  tableId: string;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto w-full max-w-xl">
        <form
          action={formAction}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={() => {
            try {
              window.sessionStorage.setItem(RESUME_ORDER_KEY, tableId);
            } catch {
              // Private browsing can refuse storage. The cart is still saved, the customer just opens it again.
            }
          }}
        >
          <input type="hidden" name="token" value={token} />
          {testMode ? <input type="hidden" name="test" value="1" /> : null}
          <div className="flex flex-col gap-1 pr-10">
            <SheetTitle className="text-2xl font-semibold">Sign in to place your order</SheetTitle>
            <SheetDescription className="text-base text-text-muted">
              Use your Google account so the restaurant knows who is ordering. Your order is saved and waiting for you.
            </SheetDescription>
          </div>
          <FormMessage state={state} />
          <SubmitButton variant="outline" size="lg" pendingLabel="Opening Google">
            <GoogleMark />
            Continue with Google
          </SubmitButton>
          <p className="text-sm text-text-muted">
            Read how we handle your details in the{" "}
            <Link href="/privacy" target="_blank" className="underline underline-offset-4">
              privacy notice
            </Link>
            .
          </p>
        </form>
      </SheetContent>
    </Sheet>
  );
}
