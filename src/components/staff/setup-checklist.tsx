import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/staff/copy-button";
import type { Checklist } from "@/modules/onboarding";

/**
 * The setup checklist (UX_2.7.1): "Setup 5 of 8", each item with its status and a button that opens the exact screen.
 * Required items are marked. When the last required item is done it becomes the ready card with the page address (UX_2.7.2).
 */
export function SetupChecklist({
  checklist,
  pageUrl,
}: {
  checklist: Checklist;
  pageUrl: string | null;
}) {
  if (checklist.ready) {
    return (
      <Card className="border-success">
        <CardHeader>
          <CardTitle>You are ready to take orders</CardTitle>
          <CardDescription>
            Everything needed to go live is done. Share your page address with guests.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          {pageUrl ? (
            <>
              <p className="font-mono text-base break-all">{pageUrl}</p>
              <CopyButton text={pageUrl} />
            </>
          ) : null}
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Setup {checklist.doneCount} of {checklist.total}
        </CardTitle>
        <CardDescription>Finish the items marked Needed to start taking orders.</CardDescription>
        <div
          className="h-2 overflow-hidden rounded-full bg-surface-sunken"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={checklist.total}
          aria-valuenow={checklist.doneCount}
          aria-label="Setup progress"
        >
          <div
            className="h-full bg-primary"
            style={{ width: `${(checklist.doneCount / checklist.total) * 100}%` }}
          />
        </div>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y divide-border">
          {checklist.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              {item.done ? (
                <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <Circle className="size-6 shrink-0 text-text-muted" aria-hidden="true" />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="font-medium">
                  {item.title} <span className="sr-only">{item.done ? "Done" : "Not done"}</span>
                </p>
                <p className="text-sm text-text-muted">{item.hint}</p>
              </div>
              {item.required && !item.done ? <Badge tone="warning">Needed</Badge> : null}
              {!item.done && item.href ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={item.href}>Open</Link>
                </Button>
              ) : null}
              {!item.done && !item.href ? (
                <span className="text-sm text-text-muted">Coming soon</span>
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
