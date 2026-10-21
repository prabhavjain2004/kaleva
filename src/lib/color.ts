/** WCAG contrast helpers (UX_0.6.2, UX_0.6.5). Pure functions; used by tokens tests and by the server when an owner picks a colour. */

export type Rgb = { r: number; g: number; b: number };

const HEX = /^#?([0-9a-f]{6})$/i;

export function isHexColour(value: string): boolean {
  return HEX.test(value.trim());
}

export function normaliseHex(value: string): string {
  const m = HEX.exec(value.trim());
  if (!m?.[1]) throw new RangeError(`Not a 6-digit hex colour: ${value}`);
  return `#${m[1].toLowerCase()}`;
}

export function hexToRgb(hex: string): Rgb {
  const h = normaliseHex(hex).slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export const AA_TEXT = 4.5;
export const AA_LARGE_TEXT = 3;

const WHITE = "#ffffff";
const INK = "#12161c";

/** Picks white or ink, whichever reads better on the given background. */
export function readableTextOn(background: string): { colour: string; ratio: number } {
  const white = contrastRatio(background, WHITE);
  const ink = contrastRatio(background, INK);
  return white >= ink ? { colour: WHITE, ratio: white } : { colour: INK, ratio: ink };
}
