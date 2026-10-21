import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, XOctagon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

const alertVariants = cva("flex gap-3 rounded-(--card-radius) border p-3 text-sm", {
  variants: {
    tone: {
      info: "border-info text-text",
      success: "border-success text-text",
      warning: "border-warning text-text",
      danger: "border-danger text-text",
    },
  },
  defaultVariants: { tone: "info" },
});

const icons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XOctagon,
} as const;
const iconColour = {
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
} as const;

/** An inline message. Icon, words and colour together; colour is never the only signal (UX_0.6.9). */
export function Alert({
  className,
  tone = "info",
  title,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> &
  VariantProps<typeof alertVariants> & { title?: string }) {
  const t = tone ?? "info";
  const Icon = icons[t];
  return (
    <div
      role={t === "danger" || t === "warning" ? "alert" : "status"}
      className={cn(alertVariants({ tone }), className)}
      {...props}
    >
      <Icon className={cn("mt-0.5 size-5 shrink-0", iconColour[t])} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="text-text-muted">{children}</div> : null}
      </div>
    </div>
  );
}
