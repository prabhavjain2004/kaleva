import type { PrintDocument, PrintLine } from "./schema";

/**
 * ESC/POS for thermal printers (Tech_9.5.1, ADR 0002). Pure: a laid-out document in, bytes out.
 * Characters a thermal printer's default code page cannot show are replaced with plain ones, so a
 * rupee sign or an accented letter never prints as garbage.
 */
const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Characters across one line: 58 mm paper holds 32, 80 mm paper holds 48. */
export function charsPerLine(paperWidthMm: number): number {
  return paperWidthMm <= 58 ? 32 : 48;
}

const REPLACEMENTS: Record<string, string> = {
  "₹": "Rs ",
  "–": "-",
  "—": "-",
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "•": "*",
  "…": "...",
  " ": " ",
};

/** Plain printable ASCII only. Unknown characters become "?". */
export function toPrintable(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFKD")) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x300 && code <= 0x36f) continue; // combining accents left over from NFKD
    if (REPLACEMENTS[ch] !== undefined) out += REPLACEMENTS[ch];
    else if (code >= 0x20 && code <= 0x7e) out += ch;
    else out += "?";
  }
  return out;
}

/** Breaks text into lines no longer than `width`, at spaces where it can. */
export function wrapText(text: string, width: number): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    let rest = raw;
    if (rest.length === 0) {
      out.push("");
      continue;
    }
    while (rest.length > width) {
      let cut = rest.lastIndexOf(" ", width);
      if (cut <= 0) cut = width;
      out.push(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
    }
    out.push(rest);
  }
  return out;
}

/** "Item name .......  Rs 250.00": a left and a right part on one line. */
export function twoColumns(left: string, right: string, width: number): string {
  const l = toPrintable(left);
  const r = toPrintable(right);
  const space = width - r.length - 1;
  if (space < 4) return `${l}\n${" ".repeat(Math.max(0, width - r.length))}${r}`;
  const shown = l.length > space ? `${l.slice(0, space - 1)}~` : l;
  return `${shown}${" ".repeat(width - shown.length - r.length)}${r}`;
}

function alignCode(align: PrintLine["align"]): number {
  return align === "center" ? 1 : align === "right" ? 2 : 0;
}

export function encodeEscPos(doc: PrintDocument, paperWidthMm: number): Buffer {
  const width = charsPerLine(paperWidthMm);
  const bytes: number[] = [ESC, 0x40]; // initialise
  const push = (text: string) => {
    for (const ch of text) bytes.push(ch.charCodeAt(0) & 0x7f);
  };
  for (const line of doc.lines) {
    // A large line is double width, so it holds half as many characters.
    const w = line.large ? Math.floor(width / 2) : width;
    bytes.push(ESC, 0x61, alignCode(line.align));
    bytes.push(ESC, 0x45, line.bold ? 1 : 0);
    bytes.push(GS, 0x21, line.large ? 0x11 : 0x00);
    for (const part of wrapText(toPrintable(line.text), w)) {
      push(part);
      bytes.push(LF);
    }
  }
  bytes.push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0);
  bytes.push(LF, LF, LF); // feed past the cutter
  bytes.push(GS, 0x56, 0x42, 0x00); // partial cut
  return Buffer.from(bytes);
}

/** The same document as plain text, for the browser print page and for tests. */
export function renderPlainText(doc: PrintDocument, paperWidthMm: number): string {
  const width = charsPerLine(paperWidthMm);
  const out: string[] = [];
  for (const line of doc.lines) {
    const w = line.large ? Math.floor(width / 2) : width;
    for (const part of wrapText(toPrintable(line.text), w)) {
      const pad =
        line.align === "center" ? Math.max(0, Math.floor((w - part.length) / 2)) : line.align === "right" ? Math.max(0, w - part.length) : 0;
      out.push(" ".repeat(pad) + part);
    }
  }
  return out.join("\n");
}
