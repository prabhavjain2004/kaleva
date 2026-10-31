"use client";

import { useTransition } from "react";
import Link from "next/link";
import { ChevronsUpDown, LogOut, Repeat, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/shared/theme-toggle";

type Action = (previous: never, formData: FormData) => Promise<unknown>;

/** The person's menu: who is signed in, switch restaurant, theme and sign out. */
export function UserMenu({
  name,
  email,
  canSwitch,
  signOut,
}: {
  name: string;
  email: string;
  canSwitch: boolean;
  signOut: () => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-auto min-h-11 w-full justify-between px-3 py-2 text-left"
        >
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium">{name}</span>
            <span className="truncate text-xs text-text-muted">{email}</span>
          </span>
          <ChevronsUpDown className="size-4 text-text-muted" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{email}</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link href="/app/switch">
            <UserRound className="size-4" aria-hidden="true" /> Switch user
          </Link>
        </DropdownMenuItem>
        {canSwitch ? (
          <DropdownMenuItem asChild>
            <Link href="/choose-restaurant">
              <Repeat className="size-4" aria-hidden="true" /> Switch restaurant
            </Link>
          </DropdownMenuItem>
        ) : null}
        <div className="px-2 py-1.5">
          <ThemeToggle />
        </div>
        <DropdownMenuSeparator />
        {/* Run the action from onSelect, not a form inside the menu: on touch screens the menu closes
            and unmounts on pointer-up, so a form submit never fires. */}
        <DropdownMenuItem
          disabled={pending}
          onSelect={(event) => {
            event.preventDefault();
            startTransition(() => signOut());
          }}
        >
          <LogOut className="size-4" aria-hidden="true" /> {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type { Action };
