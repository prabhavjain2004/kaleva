"use client";

import { useId, useState } from "react";
import { Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFormState } from "@/components/shared/action-form";

/** Phones take large photos. The picture is shrunk here first so it stays well under the 4 MB upload limit. */
const MAX_EDGE = 1600;

async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    // The server decides whether the file is a usable picture.
    return file;
  }
}

/**
 * Receipt picture for the expense form. Choosing a photo uploads it to the private store straight away; the form then
 * carries only the returned id in a hidden field and the server attaches it when the expense is saved.
 */
export function ReceiptField({ branchId }: { branchId: string }) {
  const inputId = useId();
  const state = useFormState();
  const [picked, setPicked] = useState<{ id: string; name: string; at: typeof state } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // A result that arrived after the upload and saved the expense used the picture, so the next one starts empty.
  const receipt = picked && !(state.status === "ok" && state !== picked.at) ? picked : null;
  const receiptId = receipt?.id ?? "";

  async function onPick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("branchId", branchId);
      body.set("file", await shrink(file), "receipt.jpg");
      const res = await fetch("/api/expenses/receipt", { method: "POST", body });
      const json = (await res.json()) as {
        id?: string;
        error?: { message?: string; fields?: Record<string, string[]> };
      };
      if (res.status === 201 && json.id) {
        setPicked({ id: json.id, name: file.name, at: state });
      } else {
        setError(
          json.error?.fields?.["file"]?.[0] ??
            json.error?.message ??
            "The receipt could not be uploaded. Try again.",
        );
      }
    } catch {
      setError("We could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium">Receipt (optional)</span>
      <input type="hidden" name="receiptId" value={receiptId} />
      {receiptId ? (
        <div className="flex items-center gap-2">
          <Paperclip className="size-4 text-text-muted" aria-hidden />
          <span className="truncate text-sm">{receipt?.name}</span>
          <Button
            type="button"
            variant="outline"
            onClick={() => setPicked(null)}
          >
            <X className="size-4" aria-hidden />
            Remove
          </Button>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className="flex min-h-11 cursor-pointer items-center gap-2 rounded-(--button-radius) border border-dashed border-border-strong px-4 text-sm"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Paperclip className="size-4" aria-hidden />
          )}
          {busy ? "Uploading" : "Add a photo of the receipt"}
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void onPick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      <p className="text-xs text-text-muted">Only people who can see expenses can open it.</p>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
