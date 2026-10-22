"use client";

import * as React from "react";
import { useId, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MAX_FEATURED } from "@/modules/menu/client";
import { featuredAction } from "@/app/(staff)/app/(shell)/menu/actions";
import { MenuStatus, useMenuRun } from "./use-menu-run";

type Dish = { id: string; name: string; dietaryMark: "veg" | "non_veg" | "egg" };
type Scope = { branchId: string | null; name: string; chosen: string[] };

/**
 * The featured dishes picker (UX_3.7.1): search the published dishes, add up to eight, put them in order. The
 * dishes shown first on the public page. An outlet with no list of its own uses the restaurant's.
 */
export function FeaturedPicker({
  dishes,
  scopes,
  canEdit,
}: {
  dishes: Dish[];
  scopes: Scope[];
  canEdit: boolean;
}) {
  const { run } = useMenuRun();
  const id = useId();
  const [scopeIndex, setScopeIndex] = useState(0);
  const [lists, setLists] = useState<string[][]>(scopes.map((s) => s.chosen));
  const [saved, setSaved] = useState<string[][]>(scopes.map((s) => s.chosen));
  const [query, setQuery] = useState("");
  const scope = scopes[scopeIndex] as Scope;
  const chosen = lists[scopeIndex] ?? [];
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const available = dishes.filter(
    (d) => !chosen.includes(d.id) && d.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const dirty = JSON.stringify(chosen) !== JSON.stringify(saved[scopeIndex]);
  const set = (next: string[]) => setLists((l) => l.map((x, i) => (i === scopeIndex ? next : x)));
  const swap = (i: number, delta: -1 | 1) => {
    const next = [...chosen];
    const j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j] as string, next[i] as string];
    set(next);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Featured dishes</CardTitle>
        <CardDescription>These dishes appear first on your public page.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {scopes.length > 1 ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-scope`}>Show these on</Label>
            <select
              id={`${id}-scope`}
              value={scopeIndex}
              onChange={(e) => setScopeIndex(Number(e.target.value))}
              className="h-(--input-height) w-full max-w-xs rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
            >
              {scopes.map((s, i) => (
                <option key={s.branchId ?? "all"} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
            {scope.branchId ? (
              <p className="text-sm text-text-muted">
                Leave this empty and the outlet uses the list for the whole restaurant.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <p className="font-medium" aria-live="polite">
            {chosen.length} of {MAX_FEATURED} chosen
          </p>
          {chosen.length === 0 ? (
            <p className="text-text-muted">
              Nothing chosen yet. Pick up to {MAX_FEATURED} dishes below.
            </p>
          ) : (
            <ol className="flex flex-col gap-1">
              {chosen.map((dishId, i) => {
                const dish = byId.get(dishId);
                const label = dish?.name ?? "A dish that is not published";
                return (
                  <li
                    key={dishId}
                    className="flex items-center gap-2 rounded-(--button-radius) border border-border bg-surface px-2"
                  >
                    <span className="w-5 text-center text-text-muted" aria-hidden="true">
                      {i + 1}
                    </span>
                    {dish ? <DietaryMark kind={dish.dietaryMark} /> : null}
                    <span className="min-w-0 flex-1 truncate py-2">{label}</span>
                    {!dish ? (
                      <span className="text-sm text-text-muted">Not shown to guests</span>
                    ) : null}
                    {canEdit ? (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Move ${label} up`}
                          disabled={i === 0}
                          onClick={() => swap(i, -1)}
                        >
                          <ArrowUp aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Move ${label} down`}
                          disabled={i === chosen.length - 1}
                          onClick={() => swap(i, 1)}
                        >
                          <ArrowDown aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${label}`}
                          onClick={() => set(chosen.filter((c) => c !== dishId))}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {canEdit ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-search`}>Find a dish</Label>
            <div className="relative max-w-sm">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
                aria-hidden="true"
              />
              <Input
                id={`${id}-search`}
                className="pl-9"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search your published dishes"
              />
            </div>
            {dishes.length === 0 ? (
              <p className="text-text-muted">
                Publish a dish in the menu first. Only published dishes can be featured.
              </p>
            ) : available.length === 0 ? (
              <p className="text-text-muted">No dishes match.</p>
            ) : (
              <ul className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
                {available.map((d) => (
                  <li key={d.id}>
                    <Button
                      variant="outline"
                      className="w-full justify-start"
                      disabled={chosen.length >= MAX_FEATURED}
                      onClick={() => set([...chosen, d.id])}
                      aria-label={`Add ${d.name}`}
                    >
                      <Plus aria-hidden="true" />
                      <DietaryMark kind={d.dietaryMark} />
                      <span className="truncate">{d.name}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {chosen.length >= MAX_FEATURED ? (
              <p className="text-sm text-text-muted">
                You have chosen the most you can. Remove one to add another.
              </p>
            ) : null}
          </div>
        ) : null}

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={!dirty}
              onClick={async () => {
                const r = await run(featuredAction, {
                  branchId: scope.branchId ?? "",
                  ids: JSON.stringify(chosen),
                });
                if (r.status === "ok")
                  setSaved((l) => l.map((x, i) => (i === scopeIndex ? [...chosen] : x)));
              }}
            >
              Save featured dishes
            </Button>
            <MenuStatus />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
