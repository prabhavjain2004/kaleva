"use client";

import Link from "next/link";
import { ChevronsUpDown, LogOut, Repeat } from "lucide-react";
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
        <form action={signOut}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut className="size-4" aria-hidden="true" /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type { Action };
