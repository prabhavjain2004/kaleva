import * as React from "react";
import { cn } from "@/lib/cn";

/**
 * A phone-shaped frame that shows what guests will see (UX_2.1.3). Used beside the page address, the public page editor
 * and the menu builder. It is a picture of a phone, not a control, so it is hidden from assistive technology unless the
 * caller gives it a label.
 */
export function PhoneFrame({
  children,
  label,
  className,
  style,
}: {
  children: React.ReactNode;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={style}
      className={cn(
        "mx-auto w-full max-w-72 rounded-[2rem] border-4 border-border-strong bg-surface p-1 shadow-float",
        className,
      )}
    >
      <div className="relative flex min-h-[28rem] flex-col overflow-hidden rounded-[1.6rem] bg-bg">
        <div
          className="mx-auto mt-2 h-1.5 w-16 shrink-0 rounded-full bg-border-strong"
          aria-hidden="true"
        />
        {children}
      </div>
    </div>
  );
}
