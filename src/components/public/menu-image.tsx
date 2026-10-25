"use client";

import * as React from "react";
import { useState } from "react";
import Image from "next/image";
import { UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * A dish picture that fills its parent. A picture that fails to load (a missing file, a weak connection) is replaced by a quiet
 * placeholder, so a guest never sees the browser's broken-image icon.
 */
export function MenuImage({
  src,
  alt = "",
  sizes,
  className,
  priority,
}: {
  src: string;
  alt?: string;
  sizes: string;
  className?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        className="absolute inset-0 flex items-center justify-center bg-primary-soft text-text-muted"
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
      >
        <UtensilsCrossed className="size-1/3 opacity-60" aria-hidden="true" />
      </span>
    );
  }
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      onError={() => setFailed(true)}
      className={cn("object-cover", className)}
    />
  );
}
