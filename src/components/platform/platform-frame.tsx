import * as React from "react";

/**
 * The platform console looks different from a restaurant's app on purpose (UX_1.6.1): dark, with
 * Turmeric as the accent, so nobody mistakes it for a restaurant sign-in. Tokens only.
 */
export function PlatformFrame({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-theme="dark"
      className="min-h-dvh bg-bg text-text"
      style={{ "--color-primary": "var(--turmeric-400)", "--color-primary-hover": "var(--turmeric-500)", "--color-on-primary": "var(--ink-900)", "--color-focus": "var(--turmeric-400)" } as React.CSSProperties}
    >
      {children}
    </div>
  );
}
