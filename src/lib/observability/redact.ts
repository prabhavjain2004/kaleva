/** Masking helpers. Phone numbers, emails and tokens are never logged in full (Tech_0.5.3). */

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 4) return "••••";
  return `${"•".repeat(Math.max(digits.length - 4, 4))}${digits.slice(-4)}`;
}

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return "•••";
  return `${local.slice(0, 1)}•••@${domain}`;
}

export function maskToken(token: string): string {
  if (token.length <= 8) return "••••";
  return `${token.slice(0, 4)}••••`;
}

const SENSITIVE_KEY = /(pass(word)?|secret|token|authorization|cookie|api[-_]?key|otp|credential)/i;
const PHONE_KEY = /(phone|mobile)/i;
const EMAIL_KEY = /email/i;

const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_IN_TEXT = /(?<![\d])(?:\+?91[\s-]?)?[6-9]\d{9}(?![\d])/g;

/** Masks emails and Indian-style phone numbers that appear inside free text. */
export function redactText(text: string): string {
  return text
    .replace(EMAIL_IN_TEXT, (m) => maskEmail(m))
    .replace(PHONE_IN_TEXT, (m) => maskPhone(m));
}

/** Returns a deep copy of a value with sensitive fields masked, safe to log or send to an error reporter. */
export function redactValue(value: unknown, key = "", depth = 0): unknown {
  if (value == null) return value;
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") {
    if (SENSITIVE_KEY.test(key)) return maskToken(value);
    if (PHONE_KEY.test(key)) return maskPhone(value);
    if (EMAIL_KEY.test(key)) return maskEmail(value);
    return redactText(value);
  }
  if (typeof value !== "object") return SENSITIVE_KEY.test(key) ? "[redacted]" : value;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, key, depth + 1));
  if (value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = redactValue(v, k, depth + 1);
  }
  return out;
}
