import Link from "next/link";
import { AUDIT_ACTIONS } from "@/modules/audit";
import { formatInZone } from "@/lib/time";
import type { ActivityRow } from "@/modules/platform";

/** What a platform administrator did, in words: who, what, to which restaurant, when, and the reason they wrote. */
export function ActivityList({
  rows,
  showRestaurant = true,
}: {
  rows: ActivityRow[];
  showRestaurant?: boolean;
}) {
  if (rows.length === 0) return <p className="text-sm text-text-muted">Nothing here yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-border">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-0.5 py-2.5 text-sm">
          <p>
            <span className="font-medium">
              {(AUDIT_ACTIONS as Record<string, string>)[r.action] ?? r.action}
            </span>
            {showRestaurant && r.organizationName && r.organizationId ? (
              <>
                {" · "}
                <Link
                  href={`/platform/restaurants/${r.organizationId}`}
                  className="underline underline-offset-4"
                >
                  {r.organizationName}
                </Link>
              </>
            ) : null}
          </p>
          <p className="text-text-muted">
            {r.actorName ?? "Someone"} · {formatInZone(r.at)}
          </p>
          {r.reason ? <p className="text-text-muted">&ldquo;{r.reason}&rdquo;</p> : null}
        </li>
      ))}
    </ul>
  );
}
