import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { interfaceFontClasses } from "@/lib/fonts";
import { GlobalLoading } from "@/components/shared/global-loading";
import { SkipLink } from "@/components/shared/skip-link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Kaleva", template: "%s | Kaleva" },
  description:
    "Kaleva helps restaurants take orders from the table, run the kitchen and the bill, and see how the business is doing.",
  applicationName: "Kaleva",
};

// Zoom is never disabled (UX_0.6.9).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1217" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={interfaceFontClasses} suppressHydrationWarning>
      <head>
        {/* An external file, so a strict Content-Security-Policy needs no inline script. */}
        <Script src="/theme-init.js" strategy="beforeInteractive" />
      </head>
      <body>
        <SkipLink />
        {children}
        <GlobalLoading />
      </body>
    </html>
  );
}
