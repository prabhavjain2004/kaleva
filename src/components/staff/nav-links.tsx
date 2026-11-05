"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef } from "react";
import {
  BarChart3,
  Boxes,
  ChefHat,
  Contact,
  ClipboardList,
  History,
  LayoutDashboard,
  Receipt,
  Settings,
  Sparkles,
  ShieldCheck,
  ShoppingCart,
  Table2,
  UtensilsCrossed,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";

export type NavEntry = { key: string; label: string; href: string; group: string };

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  orders: ClipboardList,
  kitchen: ChefHat,
  tables: Table2,
  menu: UtensilsCrossed,
  billing: Receipt,
  plan: Sparkles,
  reports: BarChart3,
  setup: Settings,
  team: Users,
  access: ShieldCheck,
  activity: History,
  inventory: Boxes,
  purchases: ShoppingCart,
  expenses: Wallet,
  guests: Contact,
};

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Sidebar navigation, grouped by purpose: Today, Menu, Money, Setup, Team (UX_1.2.1). */
export function SidebarNav({ items }: { items: NavEntry[] }) {
  const pathname = usePathname();
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groups.map((group) => (
        <Fragment key={group}>
          <div className="flex flex-col gap-0.5">
            <p className="px-3 pb-1 text-sm text-text-muted">{group}</p>
            {items
              .filter((i) => i.group === group)
              .map((item) => {
                const Icon = ICONS[item.key] ?? LayoutDashboard;
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-(--button-radius) px-3 text-base hover:bg-surface-sunken",
                      active && "bg-primary-soft font-medium text-primary",
                    )}
                  >
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
          </div>
        </Fragment>
      ))}
    </nav>
  );
}

/** The More pop-up closes on a tap outside it, on Escape, and when a link is chosen. */
function MoreMenu({ items, active }: { items: NavEntry[]; active: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = () => {
      if (ref.current) ref.current.open = false;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <details ref={ref} className="group relative">
      <summary
        className={cn(
          "flex min-h-14 cursor-pointer list-none flex-col items-center justify-center gap-0.5 text-xs",
          active ? "font-medium text-primary" : "text-text-muted",
        )}
      >
        <Settings className="size-5" aria-hidden="true" />
        More
      </summary>
      <ul className="absolute right-2 bottom-full mb-2 w-52 rounded-(--card-radius) border border-border bg-surface p-1 shadow-float">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              href={item.href}
              onClick={() => {
                if (ref.current) ref.current.open = false;
              }}
              className="flex min-h-11 items-center rounded-(--radius-control) px-3 hover:bg-surface-sunken"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Phone: bottom navigation with at most five items and a More item for the rest (UX_1.2.1). */
export function BottomNav({ items }: { items: NavEntry[] }) {
  const pathname = usePathname();
  const primary = items.length > 5 ? items.slice(0, 4) : items;
  const rest = items.length > 5 ? items.slice(4) : [];
  const moreActive = rest.some((i) => isActive(pathname, i.href));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-safe md:hidden"
    >
      <ul className="flex">
        {primary.map((item) => {
          const Icon = ICONS[item.key] ?? LayoutDashboard;
          const active = isActive(pathname, item.href);
          return (
            <li key={item.key} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs",
                  active ? "font-medium text-primary" : "text-text-muted",
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
        {rest.length > 0 ? (
          <li className="flex-1">
            <MoreMenu items={rest} active={moreActive} />
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
