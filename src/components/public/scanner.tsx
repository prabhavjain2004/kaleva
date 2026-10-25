"use client";

import * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, CameraOff, Loader2, QrCode, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicHero } from "@/components/shared/public-hero";
import { cn } from "@/lib/cn";

type State =
  "intro" | "starting" | "scanning" | "found" | "blocked" | "no-camera" | "unsupported" | "wrong";

const TABLE_PATH = /^\/t\/[A-Za-z0-9_-]{16,64}$/;

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

/**
 * The QR scanner (UX_4.3.3, Tech_4.3.3). Camera access is asked for only after the person taps the button, and a short note says
 * why first. It reads codes with the browser's own detector where there is one and a small decoder otherwise. It accepts only an
 * address on this site whose path is `/t/<token>`; anything else is ignored with a gentle message.
 */
export function Scanner({ closeHref }: { closeHref: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>("intro");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const loop = useRef<number | null>(null);
  const alive = useRef(true);

  const stop = useCallback(() => {
    if (loop.current !== null) window.clearTimeout(loop.current);
    loop.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
    };
  }, [stop]);

  const handleValue = useCallback(
    (raw: string): boolean => {
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        return false;
      }
      if (url.origin !== window.location.origin || !TABLE_PATH.test(url.pathname)) return false;
      stop();
      setState("found");
      router.push(url.pathname);
      return true;
    },
    [router, stop],
  );

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    setState("starting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      if (!alive.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      const el = video.current;
      if (!el) return;
      el.srcObject = media;
      await el.play();
      setState("scanning");

      const Native = (window as unknown as { BarcodeDetector?: DetectorConstructor })
        .BarcodeDetector;
      const detector = Native ? new Native({ formats: ["qr_code"] }) : null;
      const canvas = document.createElement("canvas");
      let decode:
        ((data: Uint8ClampedArray, w: number, h: number) => { data: string } | null) | null = null;
      if (!detector) decode = (await import("jsqr")).default;

      const tick = async () => {
        if (!alive.current || !video.current || video.current.readyState < 2) {
          loop.current = window.setTimeout(tick, 200);
          return;
        }
        try {
          let value: string | null = null;
          if (detector) {
            value = (await detector.detect(video.current))[0]?.rawValue ?? null;
          } else if (decode) {
            const w = video.current.videoWidth;
            const h = video.current.videoHeight;
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video.current, 0, 0, w, h);
              value = decode(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? null;
            }
          }
          if (value && !handleValue(value)) {
            setState("wrong");
            loop.current = window.setTimeout(() => {
              if (alive.current) setState("scanning");
              loop.current = window.setTimeout(tick, 200);
            }, 2500);
            return;
          }
        } catch {
          // A frame that cannot be read is skipped.
        }
        if (alive.current && stream.current) loop.current = window.setTimeout(tick, 200);
      };
      loop.current = window.setTimeout(tick, 200);
    } catch (error) {
      const name = (error as { name?: string })?.name;
      setState(name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "no-camera");
    }
  };

  const problem =
    state === "blocked"
      ? "Camera access is off. Open your phone's camera app and scan the code on your table."
      : state === "no-camera"
        ? "We could not find a camera on this device. Open your phone's camera app and scan the code on your table."
        : state === "unsupported"
          ? "This browser cannot use the camera here. Open your phone's camera app and scan the code on your table."
          : null;

  return (
    <main id="content" className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 bg-bg">
      <PublicHero>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-3xl leading-[1.1] font-semibold">Scan your table</h1>
          <Button
            asChild
            variant="ghost"
            size="icon"
            shape="pill"
            aria-label="Close the scanner"
            className="text-restaurant-on-accent hover:bg-[color-mix(in_srgb,var(--color-restaurant-on-accent)_16%,transparent)]"
          >
            <Link href={closeHref}>
              <X aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </PublicHero>

      {state === "intro" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-primary-soft text-primary">
            <QrCode className="size-7" aria-hidden="true" />
          </span>
          <p className="max-w-prose text-lg">
            Kaleva needs your camera to scan the table code. Nothing is recorded.
          </p>
          <Button size="lg" shape="pill" onClick={() => void start()}>
            <Camera aria-hidden="true" />
            Open the camera
          </Button>
        </div>
      ) : null}

      {problem ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center"
        >
          <span className="flex size-16 items-center justify-center rounded-full bg-primary-soft text-primary">
            <CameraOff className="size-7" aria-hidden="true" />
          </span>
          <p className="max-w-prose text-lg">{problem}</p>
          <Button asChild variant="outline" shape="pill">
            <Link href={closeHref}>Back to the menu</Link>
          </Button>
        </div>
      ) : null}

      <div
        className={cn(
          "flex flex-col gap-3 px-4 pb-6",
          state === "intro" || problem ? "hidden" : "flex",
        )}
      >
        <div className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-3xl border border-border-strong bg-surface-sunken shadow-float">
          <video
            ref={video}
            playsInline
            muted
            aria-label="Camera view"
            className="size-full object-cover"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-8 rounded-2xl border-4 border-restaurant-accent"
          />
        </div>
        <p role="status" className="min-h-6 text-center text-lg">
          {state === "starting" ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Asking for the camera
            </span>
          ) : state === "scanning" ? (
            "Point your camera at the QR code on your table"
          ) : state === "found" ? (
            "Found it. Opening the menu"
          ) : state === "wrong" ? (
            "That code is not for ordering here. Scan the code on your table."
          ) : null}
        </p>
      </div>
    </main>
  );
}
