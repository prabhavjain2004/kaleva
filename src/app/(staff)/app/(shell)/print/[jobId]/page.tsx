import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page";
import { PrintSheet } from "@/components/staff/print-sheet";
import { isAppError } from "@/lib/errors";
import { requireTenantContext } from "@/modules/access";
import { getPrintJob } from "@/modules/printing";
import { markPrintedAction } from "../../settings/printers/actions";

export const metadata: Metadata = { title: "Print" };
export const dynamic = "force-dynamic";

/** A ticket, receipt or test page, ready for the browser to print. */
export default async function PrintPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const ctx = await requireTenantContext();
  const job = await getPrintJob(ctx, jobId).catch((e: unknown) => {
    if (isAppError(e) && e.code === "not_found") return null;
    throw e;
  });
  if (!job) notFound();
  return (
    <div className="flex flex-col gap-6">
      <div className="print:hidden">
        <PageHeader title={job.title} description={job.status === "printed" ? "This one has already been printed." : "Press Print, then confirm that it printed."} />
      </div>
      <PrintSheet jobId={job.id} text={job.text} widthMm={job.paperWidthMm} markPrinted={markPrintedAction} />
    </div>
  );
}
