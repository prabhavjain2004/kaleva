import { AlertTriangle } from "lucide-react";
import { MoneyText } from "@/components/shared/money-text";
import type { UnpaidClosuresReport } from "@/modules/reports/client";

/**
 * Tables staff closed with money unpaid (issue #74): who, why, how much and when, with the total on its own line. It is money the
 * restaurant gave up, so it is shown apart from sales and is never added to them.
 */
export function UnpaidClosures({
  report,
  heading = "Closed with money unpaid",
}: {
  report: UnpaidClosuresReport;
  heading?: string;
}) {
  if (report.count === 0) {
    return (
      <p className="text-xs text-text-muted py-4 text-center">No table was closed with money unpaid.</p>
    );
  }
  return (
    <section aria-label={heading} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
          <AlertTriangle className="size-4 text-state-late" aria-hidden="true" />
          {heading}
        </h3>
        <p className="text-sm text-text-muted">
          {report.count} {report.count === 1 ? "table" : "tables"} · <MoneyText paise={report.totalPaise} className="font-semibold text-text" />{" "}
          not in sales
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="border-b border-border text-text-muted font-medium">
              <th className="py-2">Time</th>
              <th className="py-2">Table</th>
              <th className="py-2">Closed by</th>
              <th className="py-2">Reason</th>
              <th className="py-2 text-right">Unpaid</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {report.rows.map((r) => (
              <tr key={r.sessionId}>
                <td className="py-2 text-text-muted whitespace-nowrap">
                  {new Date(r.closedAt).toLocaleString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </td>
                <td className="py-2 font-medium text-text">{r.tableLabel}</td>
                <td className="py-2">{r.closedByName}</td>
                <td className="py-2">
                  {r.reason}
                  {r.note ? <span className="block text-text-muted">{r.note}</span> : null}
                </td>
                <td className="py-2 text-right font-semibold">
                  <MoneyText paise={r.unpaidPaise} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
