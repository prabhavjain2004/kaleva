import { z } from "zod";
import { AppError } from "../errors";

/** Small readers for FormData, shared by the Server Actions. They never trust the shape of what a browser sent. */
export function formText(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

/** A checkbox or switch: present and "on" or "true" means yes. */
export function formBool(fd: FormData, key: string): boolean {
  const v = formText(fd, key);
  return v === "on" || v === "true";
}

/** A required number. A blank or non-numeric entry becomes a message next to that field, in plain words. */
export function formNumber(fd: FormData, key: string, label: string): number {
  const raw = formText(fd, key).trim();
  const n = raw === "" ? Number.NaN : Number(raw);
  if (!Number.isFinite(n)) {
    const message = `Enter a number for ${label}.`;
    throw AppError.validation(message, { [key]: [message] });
  }
  return n;
}

export function formNumberOr(fd: FormData, key: string, fallback: number): number {
  const raw = formText(fd, key).trim();
  const n = raw === "" ? Number.NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function formStrings(fd: FormData, key: string): string[] {
  return fd.getAll(key).filter((v): v is string => typeof v === "string");
}

export function formJson<T>(fd: FormData, key: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(formText(fd, key));
  } catch {
    throw AppError.validation("The form could not be read. Reload the page and try again.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the highlighted fields and try again.");
  return parsed.data;
}

/** An amount typed in rupees ("120", "1,200.50") as integer paise. Blank gives `undefined`; a bad entry becomes a message on that field. */
export function formRupees(fd: FormData, key: string, label: string, options: { optional?: boolean } = {}): number | undefined {
  const raw = formText(fd, key).trim();
  if (raw === "") {
    if (options.optional) return undefined;
    const message = `Enter an amount for ${label}.`;
    throw AppError.validation(message, { [key]: [message] });
  }
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    const message = `Enter ${label} in rupees, for example 120 or 120.50.`;
    throw AppError.validation(message, { [key]: [message] });
  }
  const [whole = "0", frac = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
