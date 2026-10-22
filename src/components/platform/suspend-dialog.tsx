"use client";

import { useState } from "react";
import { AlertTriangle, Power, PowerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ActionForm, TextField, TextAreaField } from "@/components/shared/action-form";
import type { ActionState } from "@/lib/http/action";

export function SuspendTenantDialog({
  action,
  organizationId,
  restaurantName,
}: {
  action: (previous: ActionState, fd: FormData) => Promise<ActionState>;
  organizationId: string;
  restaurantName: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700 dark:text-red-400">
          <PowerOff className="size-3.5 mr-1" aria-hidden="true" />
          Suspend
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
            <AlertTriangle className="size-5" aria-hidden="true" />
            Suspend {restaurantName}
          </DialogTitle>
          <DialogDescription>
            Suspending pauses customer ordering. Open tables can still be served, billed, and closed so no revenue is stranded. Staff will see a top banner.
          </DialogDescription>
        </DialogHeader>

        <ActionForm
          action={action}
          submit="Suspend restaurant"
          submitVariant="danger"
          onSuccess={() => setOpen(false)}
        >
          <input type="hidden" name="organizationId" value={organizationId} />
          <TextAreaField
            name="reason"
            label="Audit Reason"
            hint="Explain why this restaurant is being suspended (min 10 characters)."
            required
            rows={3}
          />
          <TextField
            name="confirmedName"
            label={`Type "${restaurantName}" to confirm`}
            required
            autoComplete="off"
          />
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function ReactivateTenantDialog({
  action,
  organizationId,
  restaurantName,
}: {
  action: (previous: ActionState, fd: FormData) => Promise<ActionState>;
  organizationId: string;
  restaurantName: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="text-emerald-600 hover:text-emerald-700">
          <Power className="size-3.5 mr-1" aria-hidden="true" />
          Reactivate
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reactivate {restaurantName}</DialogTitle>
          <DialogDescription>
            This restores normal restaurant operations, lifting ordering pauses and banner warnings.
          </DialogDescription>
        </DialogHeader>

        <ActionForm
          action={action}
          submit="Reactivate restaurant"
          onSuccess={() => setOpen(false)}
        >
          <input type="hidden" name="organizationId" value={organizationId} />
          <TextAreaField
            name="reason"
            label="Audit Reason"
            hint="Explain why this restaurant is being reactivated (min 10 characters)."
            required
            rows={3}
          />
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
