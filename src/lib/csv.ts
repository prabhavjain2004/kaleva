/**
 * CSV writing for exports. Text that a spreadsheet would read as a formula is prefixed with an
 * apostrophe so it opens as text: a reason typed as `=HYPERLINK(...)` must not run on an Admin's
 * machine. Plain numbers, including negatives, are left alone.
 */
export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  let str = val instanceof Date ? val.toISOString() : String(val);
  if (typeof val !== "number" && /^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
}

/** Rupees with two decimals, from integer paise. */
export function rupees(paise: number | null | undefined): string {
  return ((paise ?? 0) / 100).toFixed(2);
}
