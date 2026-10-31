import type { TaxBreakupItem } from "./schema";

/** One line of tax as a guest reads it on a receipt: a label such as "CGST 2.5%" and the tax in paise. */
export type TaxDisplayLine = { label: string; taxPaise: number };

/** 500 basis points read as "5%", 250 as "2.5%". */
function percentText(rateBp: number): string {
  return `${Number((rateBp / 100).toFixed(2))}%`;
}

/**
 * How the tax on a bill is shown on a receipt. A restaurant sells inside one state, so GST is shown the way an Indian tax invoice
 * shows it: half as CGST (central) and half as SGST (state). The bill's total tax is unchanged, only how it is written. When the
 * tax is an odd number of paise, CGST takes the extra paisa. Any tax that is not GST is shown under its own name.
 *
 * Unreviewed by the accountant (braindump A114, issue #34).
 */
export function taxDisplayLines(breakup: readonly TaxBreakupItem[]): TaxDisplayLine[] {
  const lines: TaxDisplayLine[] = [];
  for (const item of [...breakup].sort((a, b) => a.rateBp - b.rateBp)) {
    if (item.taxPaise <= 0) continue;
    if (/^gst\b/i.test(item.rateName.trim())) {
      const central = Math.ceil(item.taxPaise / 2);
      const half = percentText(item.rateBp / 2);
      lines.push({ label: `CGST ${half}`, taxPaise: central });
      lines.push({ label: `SGST ${half}`, taxPaise: item.taxPaise - central });
    } else {
      lines.push({
        label: `${item.rateName} ${percentText(item.rateBp)}`,
        taxPaise: item.taxPaise,
      });
    }
  }
  return lines;
}
