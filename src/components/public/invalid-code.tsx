import * as React from "react";
import { QrCode } from "lucide-react";
import { StatusPage } from "@/components/shared/public-hero";

/** One neutral page for every bad table code (UX_4.4.3). It says nothing about why, so no code can be probed. */
export function InvalidCode() {
  return (
    <StatusPage icon={QrCode} title="This QR code is not working.">
      <p>Please ask a member of staff for help.</p>
    </StatusPage>
  );
}
