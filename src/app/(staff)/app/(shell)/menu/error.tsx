"use client";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/shared/state-panels";

export default function MenuError({ reset }: { error: Error; reset: () => void }) {
  return (
    <ErrorState
      title="The menu did not load"
      body="Check your connection and try again. Your changes so far are saved."
      action={<Button onClick={reset}>Try again</Button>}
    />
  );
}
