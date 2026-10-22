import * as React from "react";
import { QrCode } from "lucide-react";

/** One neutral page for every bad table code (UX_4.4.3). It says nothing about why, so no code can be probed. */
export function InvalidCode() {
  return (
    <main
      id="content"
      className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center"
    >
      <QrCode className="size-10 text-text-muted" aria-hidden="true" />
      <h1 className="text-2xl font-semibold">This QR code is not working.</h1>
      <p className="text-text-muted">Please ask a member of staff for help.</p>
    </main>
  );
}
