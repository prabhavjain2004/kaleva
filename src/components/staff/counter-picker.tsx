"use client";

import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const MIN_LENGTH = 2;
const MAX_LENGTH = 40;

/** One space between words and none at the ends, so "  Dosa   corner " and "Dosa corner" are the same counter. */
const tidy = (value: string) => value.trim().replace(/\s+/g, " ");

/**
 * Which kitchen counters the outlet has (UX_2.5.1). The counters we suggest start ticked. The person adds their own one
 * at a time: type a name, then press "Add counter" (or Enter), and it joins the list, ticked. Each added counter can be
 * removed again. A name that was typed but never added is still sent, so nothing is lost when they carry on.
 *
 * It submits the same fields as before: one `counter` per ticked name, and `moreCounters` for text left in the box.
 */
export function CounterPicker({ suggested }: { suggested: string[] }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | undefined>();

  const listed = (name: string) =>
    [...suggested, ...added].some((n) => n.toLowerCase() === name.toLowerCase());

  function add() {
    const name = tidy(draft);
    if (name.length < MIN_LENGTH) {
      setError(`Give the counter a name of at least ${MIN_LENGTH} letters.`);
    } else if (listed(name)) {
      setError(`${name} is already in the list.`);
    } else {
      setAdded((list) => [...list, name]);
      setDraft("");
      setError(undefined);
    }
    // Back in the box, ready for the next counter.
    input.current?.focus();
  }

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium">Which counters do you have?</legend>
      {suggested.map((name) => (
        <label key={name} className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            name="counter"
            value={name}
            defaultChecked
            className="size-5 accent-primary"
          />
          <span className="text-base">{name}</span>
        </label>
      ))}
      {added.map((name) => (
        <div key={name} className="flex min-h-11 items-center gap-3">
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              name="counter"
              value={name}
              defaultChecked
              className="size-5 accent-primary"
            />
            <span className="truncate text-base">{name}</span>
          </label>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${name}`}
            onClick={() => setAdded((list) => list.filter((n) => n !== name))}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ))}
      {/* Text typed but not added yet still counts when the form is sent. */}
      <input type="hidden" name="moreCounters" value={tidy(draft)} />
      <Field
        className="mt-2"
        label="Add another counter"
        htmlFor={id}
        hint="Type a name and press Add counter. You can add as many as you need, for example Dosa or Chaat."
        error={error}
      >
        <div className="flex items-start gap-2">
          <Input
            ref={input}
            id={id}
            value={draft}
            maxLength={MAX_LENGTH}
            autoComplete="off"
            enterKeyHint="done"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(undefined);
            }}
            onKeyDown={(e) => {
              // Enter adds the counter. It must not send the whole step.
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          <Button variant="outline" onClick={add} disabled={tidy(draft).length === 0}>
            <Plus aria-hidden="true" />
            Add counter
          </Button>
        </div>
      </Field>
    </fieldset>
  );
}
