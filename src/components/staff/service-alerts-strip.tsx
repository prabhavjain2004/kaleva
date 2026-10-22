"use client";

import * as React from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check, Clock, Receipt, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IDLE } from "@/lib/http/action";
import { cn } from "@/lib/cn";
import type { ServiceRequestView } from "@/modules/orders/client";
import {
  acknowledgeServiceRequestAction,
  resolveServiceRequestAction,
} from "@/app/(staff)/app/(shell)/tables/actions";

export function ServiceAlertsStrip({
  requests,
  canRespond,
}: {
  requests: ServiceRequestView[];
  canRespond: boolean;
}) {
  const router = useRouter();
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  if (requests.length === 0) return null;

  const handleAcknowledge = async (requestId: string) => {
    setSubmittingId(requestId);
    const fd = new FormData();
    fd.set("requestId", requestId);
    try {
      await acknowledgeServiceRequestAction(IDLE, fd);
      router.refresh();
    } finally {
      setSubmittingId(null);
    }
  };

  const handleResolve = async (requestId: string) => {
    setSubmittingId(requestId);
    const fd = new FormData();
    fd.set("requestId", requestId);
    try {
      await resolveServiceRequestAction(IDLE, fd);
      router.refresh();
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-(--card-radius) border border-warning/40 bg-warning/5 p-4 shadow-xs">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-base font-bold text-text">
          <Bell className="size-4 text-warning" aria-hidden="true" />
          <span>Active Service Requests ({requests.length})</span>
        </h2>
      </div>

      <div className="flex flex-col gap-2 pt-1">
        {requests.map((req) => {
          const isBill = req.type === "request_bill";
          const isAck = req.status === "acknowledged";
          const isBusy = submittingId === req.id;

          return (
            <div
              key={req.id}
              className={cn(
                "flex flex-wrap items-center justify-between gap-3 rounded-(--card-radius) border bg-surface p-3 transition-colors",
                isBill ? "border-state-late/30" : "border-warning/30",
              )}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full",
                    isBill ? "bg-state-late/10 text-state-late" : "bg-warning/10 text-warning",
                  )}
                >
                  {isBill ? <Receipt className="size-4" /> : <Bell className="size-4" />}
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-base">{req.tableLabel}</span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-xs font-semibold",
                        isAck
                          ? "bg-primary/10 text-primary border border-primary/20"
                          : "bg-surface-sunken text-text-muted border border-border",
                      )}
                    >
                      {isAck ? "On the way" : "Waiting"}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted">
                    {isBill ? "Requested bill" : "Called for waiter"} · {req.ageMinutes}m ago
                  </p>
                </div>
              </div>

              {canRespond ? (
                <div className="flex items-center gap-2">
                  {!isAck ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleAcknowledge(req.id)}
                      disabled={isBusy}
                      className="gap-1.5 font-semibold text-primary"
                    >
                      <UserCheck className="size-4" />
                      <span>On the way</span>
                    </Button>
                  ) : null}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleResolve(req.id)}
                    disabled={isBusy}
                    className="gap-1.5 hover:border-state-accepted hover:text-state-accepted"
                  >
                    <Check className="size-4" />
                    <span>Done</span>
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
