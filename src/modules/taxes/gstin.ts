/**
 * GSTIN validation (Tech_2.6.2): 15 characters, a state code, the holder's PAN, an entity number, the letter Z
 * and a check character. The check character is verified, so a typo is caught before it reaches a receipt.
 * Unreviewed: confirm the rules with a chartered accountant before billing launches (HLD_6.1.3).
 */
const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHAPE = /^(\d{2})([A-Z]{5}\d{4}[A-Z])([1-9A-Z])Z([0-9A-Z])$/;

/** State and union-territory codes issued for GST (01 to 38, plus 97 and 99 for other territory and centre jurisdiction). */
const VALID_STATE_CODES = new Set([
  ...Array.from({ length: 38 }, (_, i) => String(i + 1).padStart(2, "0")),
  "97",
  "99",
]);

export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = CHARS.indexOf(first14[i] ?? "");
    if (value < 0) return "";
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36] ?? "";
}

export type GstinResult = { ok: true; gstin: string; stateCode: string; pan: string } | { ok: false; message: string };

export function validateGstin(input: string): GstinResult {
  const gstin = input.replace(/\s+/g, "").toUpperCase();
  if (gstin.length !== 15) return { ok: false, message: "GSTIN should be 15 characters." };
  const m = SHAPE.exec(gstin);
  if (!m) return { ok: false, message: "GSTIN is not in the right format. It looks like 27AAPFU0939F1ZV." };
  const [, stateCode = "", pan = ""] = m;
  if (!VALID_STATE_CODES.has(stateCode)) return { ok: false, message: "The first two digits are not a valid state code." };
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) {
    return { ok: false, message: "The last character does not match. Check the number for a typing mistake." };
  }
  return { ok: true, gstin, stateCode, pan };
}
