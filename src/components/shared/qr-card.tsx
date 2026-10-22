import * as React from "react";
import { cn } from "@/lib/cn";

/**
 * A printable QR card (UX_2.4.2): the table name large and "Scan to order" under the code. The SVG comes from our own
 * QR renderer, never from user input, and carries a quiet zone so it scans when printed.
 */
export function QrCard({
  label,
  svg,
  caption = "Scan to order",
  className,
}: {
  label: string;
  svg: string;
  caption?: string;
  className?: string;
}) {
  return (
    <figure
      className={cn(
        "qr-card flex flex-col items-center gap-2 rounded-(--card-radius) border border-border-strong bg-paper p-4 text-center text-paper-ink",
        className,
      )}
    >
      <figcaption className="text-3xl font-semibold">{label}</figcaption>
      {/* The code is an SVG from our own renderer, shown as an image so it can never run script. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
        alt={`QR code for ${label}`}
        className="aspect-square w-full max-w-56"
      />
      <p className="text-lg">{caption}</p>
    </figure>
  );
}
