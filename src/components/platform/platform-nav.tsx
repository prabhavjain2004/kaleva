"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const ITEMS = [
  { href: "/platform", label: "Overview", exact: true },
  { href: "/platform/restaurants", label: "Restaurants" },
  { href: "/platform/plans", label: "Plans and pricing" },
  { href: "/platform/promos", label: "Promo codes" },
  { href: "/platform/flags", label: "Feature flags" },
  { href: "/platform/activity", label: "Activity" },
  { href: "/platform/admins", label: "Admins" },
  { href: "/platform/system", label: "System config" },
] as const;

/** The console's menu. It scrolls sideways on a phone instead of disappearing, and marks the page you are on. */
export function PlatformNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Platform"
      className="flex gap-1 overflow-x-auto border-b border-border px-4 py-2 text-sm md:px-8"
    >
      {ITEMS.map((item) => {
        const current =
          "exact" in item && item.exact ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-(--button-radius) px-3 py-1.5 font-medium transition-colors",
              current ? "bg-primary-soft text-primary" : "text-text-muted hover:text-text",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
