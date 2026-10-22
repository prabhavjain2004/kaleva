import type { Metadata } from "next";
import { PrintButton } from "@/components/staff/print-button";
import { QrCard } from "@/components/shared/qr-card";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { can, requireTenantContext } from "@/modules/access";
import { listQrCards } from "@/modules/tables";
import { resolveActiveOutlet } from "../../../active-outlet";

export const metadata: Metadata = { title: "Print QR codes", robots: { index: false } };
export const dynamic = "force-dynamic";

/** An A4 print layout (UX_2.4.2): the table name large and "Scan to order" under each code, two cards across. */
export default async function PrintQrPage({ searchParams }: { searchParams: Promise<{ table?: string }> }) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "qr.manage", { branchId: active.id })) return <NoAccess area="QR codes" />;
  const { table } = await searchParams;
  const cards = await listQrCards(ctx, active.id, table ? [table] : undefined);
  if (cards.length === 0) return <EmptyState title="No QR codes to print" body="Add tables first, or replace a switched-off code." />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Print QR codes" description="Print on plain A4 paper at full size. Cut along the cards and place one on each table." actions={<PrintButton />} className="print:hidden" />
      <div className="qr-sheet grid grid-cols-1 gap-4 sm:grid-cols-2">
        {cards.map((c) => (
          <QrCard key={c.tableId} label={c.label} svg={c.svg} />
        ))}
      </div>
    </div>
  );
}
