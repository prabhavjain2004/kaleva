import * as React from "react";
import { formatInr } from "@/lib/money";
import { cn } from "@/lib/cn";

/** Rupee amounts in tabular figures (UX_0.6.3). Negative amounts are styled and keep their minus sign. */
export function MoneyText({
  paise,
  trimZeroDecimals = false,
  className,
}: {
  paise: number;
  trimZeroDecimals?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("money font-mono", paise < 0 && "text-danger", className)}>
      {formatInr(paise, { trimZeroDecimals })}
    </span>
  );
}
