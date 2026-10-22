"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export type SectionLink = { href: string; label: string };

/** The list of sections inside Settings (UX_2.2.1): a left list on laptops, a scrolling row on phones. */
export function SectionNav({ items, label }: { items: SectionLink[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label={label}
      className="-mx-4 overflow-x-auto px-4 md:mx-0 md:w-56 md:shrink-0 md:overflow-visible md:px-0"
    >
      <ul className="flex gap-1 md:flex-col">
        {items.map((item) => {
          const active =
            item.href === items[0]?.href
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center rounded-(--button-radius) px-3 text-base font-medium whitespace-nowrap",
                  active ? "bg-primary-soft text-primary" : "text-text hover:bg-surface-sunken",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
