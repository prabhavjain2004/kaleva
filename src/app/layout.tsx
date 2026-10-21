import type { Metadata, Viewport } from "next";
import { interfaceFontClasses } from "@/lib/fonts";
import { themeInitScript } from "@/components/shared/theme-toggle";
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
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={interfaceFontClasses} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
