"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/checkbox";
import { ActionForm, SwitchField, TextField } from "@/components/shared/action-form";
import type { ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * The Ordering section (UX_2.2.2). The confirmation switch is on by default. Turning it off while orders are waiting asks
 * first, because those orders stay waiting. Only Admins can change it; everyone else sees it read-only.
 */
export function OrderingForm({
  action,
  branchId,
  canEdit,
  initial,
  waitingOrders,
}: {
  action: Action;
  branchId: string;
  canEdit: boolean;
  initial: {
    orderConfirmationRequired: boolean;
    confirmationTimeoutMinutes: number;
    orderingEnabled: boolean;
    staleSessionAlertHours: number;
  };
  waitingOrders: number;
}) {
  const [confirm, setConfirm] = useState(initial.orderConfirmationRequired);
  const [asking, setAsking] = useState(false);
  const id = useId();

  const onToggle = (next: boolean) => {
    if (!next && waitingOrders > 0) setAsking(true);
    else setConfirm(next);
  };

  return (
    <>
      <ActionForm action={action} hideSubmit={!canEdit}>
        <input type="hidden" name="branchId" value={branchId} />
        <input type="hidden" name="orderConfirmationRequired" value={confirm ? "on" : ""} />
        <div className="flex items-start gap-3">
          <Switch
            id={`${id}-confirm`}
            checked={confirm}
            onCheckedChange={onToggle}
            disabled={!canEdit}
            aria-describedby={`${id}-confirm-desc`}
          />
          <div className="flex flex-col gap-0.5 pt-2.5">
            <Label htmlFor={`${id}-confirm`}>
              Staff confirm orders before they go to the kitchen
            </Label>
            <p id={`${id}-confirm-desc`} className="text-sm text-text-muted">
              When this is on, new customer orders wait for your team to confirm them. When off,
              orders go straight to the kitchen.
            </p>
            {!canEdit ? (
              <p className="text-sm text-text-muted">Only Admins can change this.</p>
            ) : null}
          </div>
        </div>
        {confirm ? (
          <TextField
            name="confirmationTimeoutMinutes"
            label="Alert the manager after (minutes)"
            type="number"
            inputMode="numeric"
            min={1}
            max={120}
            defaultValue={initial.confirmationTimeoutMinutes}
            disabled={!canEdit}
            hint="How long an order can wait for confirmation before the manager is alerted."
            className="max-w-48"
          />
        ) : (
          <input
            type="hidden"
            name="confirmationTimeoutMinutes"
            value={initial.confirmationTimeoutMinutes}
          />
        )}
        <SwitchField
          name="orderingEnabled"
          label="Accept new orders from guests"
          description="Turn this off to pause ordering at this outlet. Guests can still see the menu."
          defaultChecked={initial.orderingEnabled}
          disabled={!canEdit}
        />
        <TextField
          name="staleSessionAlertHours"
          label="Flag a table that has been open for (hours)"
          type="number"
          inputMode="numeric"
          min={1}
          max={48}
          defaultValue={initial.staleSessionAlertHours}
          disabled={!canEdit}
          hint="Helps you notice a table that was never closed."
          className="max-w-48"
        />
      </ActionForm>

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Turn off order confirmation?</DialogTitle>
            <DialogDescription>
              {waitingOrders === 1 ? "1 order is" : `${waitingOrders} orders are`} still waiting for
              confirmation. When you save, they will be confirmed and sent to the kitchen. New orders
              will go straight to the kitchen.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setConfirm(false);
                setAsking(false);
              }}
            >
              Turn off
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
