/**
 * A small CSV reader and writer (Tech_3.5.1). Follows RFC 4180: fields may be quoted, quotes are doubled,
 * and quoted fields may contain commas and line breaks. A byte-order mark and CRLF line endings are accepted,
 * so a file saved from Excel imports without surprises.
 */
export class CsvError extends Error {}

export function parseCsv(input: string, maxRows = 5000): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  let sawAnything = false;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    // A completely empty line (one empty field) is skipped.
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
    if (rows.length > maxRows + 1) throw new CsvError(`The file has more than ${maxRows} rows.`);
  };
  while (i < text.length) {
    const c = text[i] as string;
    sawAnything = true;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += c;
      i += 1;
      continue;
    }
    if (c === '"' && field === "") {
      inQuotes = true;
      i += 1;
    } else if (c === ",") {
      endField();
      i += 1;
    } else if (c === "\r") {
      endRow();
      i += text[i + 1] === "\n" ? 2 : 1;
    } else if (c === "\n") {
      endRow();
      i += 1;
    } else {
      field += c;
      i += 1;
    }
  }
  if (inQuotes)
    throw new CsvError("A quoted value was not closed. Check for a missing quote mark.");
  if (sawAnything && (field !== "" || row.length > 0)) endRow();
  return rows;
}

const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Spreadsheets run a cell that starts with = + - or @ as a formula. Exported cells that start that way get
 * a leading apostrophe, which the importer removes again.
 */
export function guardCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

export function unguardCell(value: string): string {
  return value.length > 1 && value[0] === "'" && FORMULA_START.test(value.slice(1))
    ? value.slice(1)
    : value;
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map(quote).join(",")).join("\r\n") + "\r\n";
}
