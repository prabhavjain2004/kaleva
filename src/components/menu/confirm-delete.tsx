"use client";

import * as React from "react";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * A delete button that asks first. The first press swaps the button for a sentence saying what will be lost and two
 * clear choices, so a delete is never one stray tap (web interface guidelines: confirm destructive actions).
 */
export function ConfirmDelete({
  label,
  prompt,
  confirmLabel = "Delete",
  onConfirm,
  disabled = false,
}: {
  label: string;
  prompt: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        variant="ghost"
        className="text-danger"
        disabled={disabled}
        onClick={() => setAsking(true)}
      >
        <Trash2 aria-hidden="true" />
        {label}
      </Button>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-(--card-radius) border border-danger p-3"
    >
      <p>{prompt}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => setAsking(false)}>
          Keep it
        </Button>
        <Button
          variant="danger"
          size="sm"
          disabled={disabled}
          onClick={async () => {
            await onConfirm();
            setAsking(false);
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
