"use client";

import * as React from "react";
import {
  Checkbox as CheckboxPrimitive,
  Switch as SwitchPrimitive,
  RadioGroup as RadioPrimitive,
} from "radix-ui";
import { Check, Circle } from "lucide-react";
import { cn } from "@/lib/cn";

/** The visible box is 24px inside a 44px tap area. */
export function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "group relative inline-flex size-11 shrink-0 items-center justify-center rounded-(--button-radius) disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="flex size-6 items-center justify-center rounded-[5px] border border-border-strong bg-surface group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary group-data-[state=indeterminate]:border-primary group-data-[state=indeterminate]:bg-primary">
        <CheckboxPrimitive.Indicator>
          <Check className="size-4 text-on-primary" aria-hidden="true" />
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  );
}

/** A switch with a 44px tap area. Always paired with a visible label and a words-only description. */
export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "group relative inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-(--chip-radius) disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="flex h-7 w-12 items-center rounded-(--chip-radius) border border-border-strong bg-surface-sunken px-0.5 transition-colors group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary">
        <SwitchPrimitive.Thumb className="block size-5 rounded-full bg-text-muted transition-transform duration-(--duration-fast) data-[state=checked]:translate-x-5 data-[state=checked]:bg-on-primary" />
      </span>
    </SwitchPrimitive.Root>
  );
}

export function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioPrimitive.Root>) {
  return <RadioPrimitive.Root className={cn("flex flex-col gap-1", className)} {...props} />;
}

export function RadioGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof RadioPrimitive.Item>) {
  return (
    <RadioPrimitive.Item
      className={cn(
        "group inline-flex size-11 shrink-0 items-center justify-center disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="flex size-6 items-center justify-center rounded-full border border-border-strong bg-surface group-data-[state=checked]:border-primary">
        <RadioPrimitive.Indicator>
          <Circle className="size-3 fill-primary text-primary" aria-hidden="true" />
        </RadioPrimitive.Indicator>
      </span>
    </RadioPrimitive.Item>
  );
}
