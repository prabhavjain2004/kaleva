import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-(--chip-radius) border px-2.5 py-0.5 text-sm font-medium",
  {
    variants: {
      tone: {
        neutral: "border-border bg-surface-sunken text-text",
        primary: "border-transparent bg-primary-soft text-primary",
        // Amber and green text do not reach 4.5:1 on a light surface, so these two keep the status colour on the border only.
        success: "border-success text-text",
        warning: "border-warning text-text",
        danger: "border-danger text-danger",
        info: "border-info text-info",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
