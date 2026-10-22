"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetTitle = DialogPrimitive.Title;
export const SheetDescription = DialogPrimitive.Description;

const sheetVariants = cva(
  "fixed z-50 flex flex-col gap-4 overflow-y-auto overscroll-contain border-border bg-surface p-5 text-text shadow-overlay",
  {
    variants: {
      side: {
        bottom:
          "animate-sheet-up inset-x-0 bottom-0 max-h-[92dvh] rounded-t-(--sheet-radius) border-t pb-safe",
        right: "animate-fade-in inset-y-0 right-0 w-full max-w-md border-l",
      },
    },
    defaultVariants: { side: "bottom" },
  },
);

/** Item sheets, cart sheets and detail drawers (UX_4.7, UX_3.4.2). */
export function SheetContent({
  className,
  side,
  children,
  closeLabel = "Close",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof sheetVariants> & { closeLabel?: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="animate-fade-in fixed inset-0 z-50 bg-overlay" />
      <DialogPrimitive.Content className={cn(sheetVariants({ side }), className)} {...props}>
        {children}
        <DialogPrimitive.Close
          aria-label={closeLabel}
          className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-(--button-radius) text-text-muted hover:bg-surface-sunken"
        >
          <X className="size-5" aria-hidden="true" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
