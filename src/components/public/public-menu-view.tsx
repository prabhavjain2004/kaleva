"use client";

import * as React from "react";
import { useState } from "react";
import type { PublicMenu } from "@/modules/publicsite/client";
import { ItemSheet } from "./item-sheet";
import { MenuBrowser } from "./menu-browser";

type Item = PublicMenu["items"][number];

/** The menu on a restaurant's public page: view only. Tapping a dish shows its details; nothing can be ordered here (PRD_4.3.2). */
export function PublicMenuView({ menu }: { menu: PublicMenu }) {
  const [selected, setSelected] = useState<Item | null>(null);
  return (
    <>
      <MenuBrowser menu={menu} mode="view" onSelectItem={setSelected} />
      <ItemSheet
        item={selected}
        menu={menu}
        open={selected !== null}
        onOpenChange={(o) => !o && setSelected(null)}
        orderable={false}
        onAdd={() => undefined}
      />
    </>
  );
}
