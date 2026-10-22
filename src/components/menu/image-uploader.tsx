"use client";

import * as React from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/cn";

export type UploadedImage = { id: string; url: string; width: number; height: number };

const MAX_ORIGINAL_BYTES = 5 * 1024 * 1024;
const MIN_GOOD_WIDTH = 800;
const ACCEPT = "image/jpeg,image/png,image/webp";
const OUTPUT_EDGE = 1600;

/** The shapes pictures are cropped to: dishes 4:3 (UX_3.3.1), logos square, covers wide. */
const ASPECTS = { dish: 4 / 3, logo: 1, cover: 16 / 9 } as const;

type Props = {
  value: { id: string; url: string } | null;
  onChange: (image: UploadedImage | null) => void;
  purpose: "menu" | "brand";
  shape?: keyof typeof ASPECTS;
  /** Used in the labels, for example "dish photo". */
  noun?: string;
  disabled?: boolean;
  className?: string;
};

function upload(
  blob: Blob,
  purpose: string,
  onProgress: (fraction: number) => void,
): Promise<UploadedImage> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/media/upload");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () =>
      reject(new Error("We could not reach the server. Check your connection and try again."));
    xhr.onload = () => {
      const body = xhr.response as
        | (UploadedImage & { error?: { message?: string; fields?: Record<string, string[]> } })
        | null;
      if (xhr.status === 201 && body && "id" in body) resolve(body);
      else
        reject(
          new Error(
            body?.error?.fields?.["file"]?.[0] ??
              body?.error?.message ??
              "The photo could not be uploaded. Try again.",
          ),
        );
    };
    const form = new FormData();
    form.set("purpose", purpose);
    form.set("file", blob, "photo.webp");
    xhr.send(form);
  });
}

/**
 * Photo upload with a crop preview (UX_3.3.1). The browser crops to the right shape, shrinks the picture and shows
 * progress; the server then checks and re-encodes it again, so nothing here is trusted for safety.
 */
export function ImageUploader({
  value,
  onChange,
  purpose,
  shape = "dish",
  noun = "photo",
  disabled,
  className,
}: Props) {
  const inputId = useId();
  const aspect = ASPECTS[shape];
  const [source, setSource] = useState<{ url: string; width: number; height: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(
    () => () => {
      if (source) URL.revokeObjectURL(source.url);
    },
    [source],
  );

  const choose = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) {
      setError("Use a JPG, PNG or WebP photo.");
      return;
    }
    if (file.size > MAX_ORIGINAL_BYTES) {
      setError("This file is too large. Maximum 5 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => setSource({ url, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("We could not open that file. Try another photo.");
    };
    img.src = url;
  };

  const busy = progress !== null;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div
        className={cn(
          "relative flex w-full items-center justify-center overflow-hidden rounded-(--card-radius) border border-dashed border-border-strong bg-surface-sunken",
          shape === "logo"
            ? "aspect-square max-w-40"
            : shape === "cover"
              ? "aspect-video"
              : "aspect-[4/3]",
        )}
      >
        {value ? (
          <Image
            src={value.url}
            alt={`Current ${noun}`}
            fill
            sizes="(min-width: 1024px) 320px, 100vw"
            className="object-cover"
          />
        ) : (
          <label
            htmlFor={inputId}
            className={cn(
              "flex size-full cursor-pointer flex-col items-center justify-center gap-2 p-4 text-center",
              (disabled || busy) && "cursor-not-allowed opacity-60",
            )}
          >
            <ImagePlus className="size-8 text-text-muted" aria-hidden="true" />
            <span className="font-medium">Add a {noun}</span>
            <span className="text-sm text-text-muted">
              Use a photo at least {MIN_GOOD_WIDTH} pixels wide.
            </span>
          </label>
        )}
        {busy ? (
          <div
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-overlay text-on-primary"
          >
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            <span>Uploading {Math.round((progress ?? 0) * 100)}%</span>
            <progress
              value={progress ?? 0}
              max={1}
              className="h-2 w-2/3"
              aria-label={`Uploading the ${noun}`}
            />
          </div>
        ) : null}
      </div>
      <input
        id={inputId}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        disabled={disabled || busy}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          asChild
          variant="outline"
          size="sm"
          className={cn((disabled || busy) && "pointer-events-none opacity-50")}
        >
          <label htmlFor={inputId}>{value ? `Change ${noun}` : `Choose a ${noun}`}</label>
        </Button>
        {value ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || busy}
            onClick={() => onChange(null)}
          >
            <Trash2 aria-hidden="true" />
            Remove
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {source ? (
        <CropDialog
          source={source}
          aspect={aspect}
          noun={noun}
          onCancel={() => setSource(null)}
          onConfirm={async (blob) => {
            setSource(null);
            setProgress(0);
            try {
              onChange(await upload(blob, purpose, setProgress));
              setError(null);
            } catch (e) {
              setError(
                e instanceof Error ? e.message : "The photo could not be uploaded. Try again.",
              );
            } finally {
              setProgress(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}

function CropDialog({
  source,
  aspect,
  noun,
  onCancel,
  onConfirm,
}: {
  source: { url: string; width: number; height: number };
  aspect: number;
  noun: string;
  onCancel: () => void;
  onConfirm: (blob: Blob) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 320, h: 320 / aspect });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const zoomId = useId();

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  const base = Math.max(size.w / source.width, size.h / source.height);
  const scale = base * zoom;
  const clamp = useCallback(
    (x: number, y: number) => {
      const maxX = Math.max(0, (source.width * scale - size.w) / 2);
      const maxY = Math.max(0, (source.height * scale - size.h) / 2);
      return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
    },
    [scale, size, source],
  );
  const position = clamp(offset.x, offset.y);

  const confirm = () => {
    const sw = size.w / scale;
    const sh = size.h / scale;
    const sx = source.width / 2 - sw / 2 - position.x / scale;
    const sy = source.height / 2 - sh / 2 - position.y / scale;
    const outW = Math.max(1, Math.min(OUTPUT_EDGE, Math.round(sw)));
    const outH = Math.max(1, Math.round(outW / aspect));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const img = new window.Image();
    img.onload = () => {
      canvas.getContext("2d")?.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
      canvas.toBlob(
        (blob) => {
          if (blob) onConfirm(blob);
        },
        "image/webp",
        0.85,
      );
    };
    img.src = source.url;
  };

  const small = source.width < MIN_GOOD_WIDTH;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Position the {noun}</DialogTitle>
          <DialogDescription>
            Drag the picture to move it. Use the slider to zoom.
          </DialogDescription>
        </DialogHeader>
        <div
          ref={frame}
          tabIndex={0}
          role="application"
          aria-label={`${noun} crop area. Use the arrow keys to move the picture.`}
          style={{ aspectRatio: String(aspect) }}
          className="relative mx-auto w-full max-w-sm touch-none overflow-hidden rounded-(--card-radius) border border-border-strong bg-surface-sunken"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, ox: position.x, oy: position.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) setOffset(clamp(d.ox + e.clientX - d.x, d.oy + e.clientY - d.y));
          }}
          onPointerUp={() => (drag.current = null)}
          onKeyDown={(e) => {
            const step = 12;
            const move: Record<string, [number, number]> = {
              ArrowLeft: [step, 0],
              ArrowRight: [-step, 0],
              ArrowUp: [0, step],
              ArrowDown: [0, -step],
            };
            const delta = move[e.key];
            if (!delta) return;
            e.preventDefault();
            setOffset(clamp(position.x + delta[0], position.y + delta[1]));
          }}
        >
          {/* A plain img on purpose: this is a local blob preview being positioned by hand. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={source.url}
            alt=""
            draggable={false}
            style={{
              width: source.width * scale,
              height: source.height * scale,
              transform: `translate(calc(-50% + ${position.x}px), calc(-50% + ${position.y}px))`,
            }}
            className="pointer-events-none absolute top-1/2 left-1/2 max-w-none select-none"
          />
        </div>
        <div className="flex items-center gap-3">
          <label htmlFor={zoomId} className="text-sm font-medium">
            Zoom
          </label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-11 flex-1 accent-(--color-primary)"
          />
        </div>
        {small ? (
          <p className="text-sm text-text-muted" role="status">
            This photo is small. A photo at least {MIN_GOOD_WIDTH} pixels wide looks best.
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={confirm}>Use this {noun}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
