"use client";

import { LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * "Need help?" on every step (UX_2.1.1). Assisted setup by NexGen FC is a later option (onboarding-ux.md section 5), so for
 * now the dialog points to the people who already know the restaurant. The contact channel is an open question (braindump).
 */
export function HelpDialog({ step }: { step: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="link" size="sm">
          <LifeBuoy aria-hidden="true" />
          Need help?
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Need help with this step?</DialogTitle>
          <DialogDescription>
            Nothing here is permanent. You can leave and come back, and every answer can be changed
            later in Settings. If you are stuck, ask another Admin of your restaurant, or reply to
            the email from NexGen FC and mention the step &ldquo;{step}&rdquo;.
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
