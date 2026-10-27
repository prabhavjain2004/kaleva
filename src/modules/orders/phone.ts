import { z } from "zod";

/**
 * Customer name and mobile number (Tech_4.5.1). Pure rules shared by the sheet in the browser and the server, which
 * validates again. A number is stored as `+91` followed by ten digits starting 6 to 9.
 */
export const PHONE_ERROR = "Enter a 10-digit mobile number.";
export const NAME_ERROR = "Enter your name, 2 to 40 characters.";

/** Accepts what people type ("98765 43210", "+91 98765-43210", "09876543210") and returns E.164, or null. */
export function normalizeIndianPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "");
  const match = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? `+91${match[1]}` : null;
}

/** "+91 98••• ••210": enough for staff to recognise, not enough to call. Full numbers need a permission. */
export function maskPhoneNumber(e164: string): string {
  const digits = e164.replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return "••••";
  return `+91 ${digits.slice(0, 2)}••• ••${digits.slice(-3)}`;
}

const phoneField = z
  .string()
  .trim()
  .max(25, PHONE_ERROR)
  .transform((v, ctx) => {
    const normalised = normalizeIndianPhone(v);
    if (!normalised) {
      ctx.addIssue({ code: "custom", message: PHONE_ERROR });
      return z.NEVER;
    }
    return normalised;
  });

const nameField = z
  .string()
  .trim()
  .min(2, NAME_ERROR)
  .max(40, NAME_ERROR)
  // Names are shown to other people at the table, so no markup and no control characters.
  .refine((v) => !/[<>\u0000-\u001F\u007F]/.test(v), NAME_ERROR);

export const customerSchema = z.object({
  name: nameField,
  phone: phoneField,
});
export type CustomerInput = z.input<typeof customerSchema>;

/** At the counter nobody has time to type a number, so the mobile number is optional (counter-service.md D9). */
export const counterCustomerSchema = z.object({
  name: nameField,
  phone: z.union([z.literal(""), phoneField]).optional(),
});

/** Like `phoneOnlySchema`, but an empty number is allowed and means none. */
export const optionalPhoneSchema = z.object({
  phone: z.union([z.literal(""), phoneField]).optional(),
});

/** After "Continue with Google" the name comes from the account, so only the number is asked. */
export const phoneOnlySchema = z.object({ phone: phoneField });

/**
 * The name shown to the table for someone who signed in with Google. It is cleaned the same way typed names are (no markup, no
 * control characters, 2 to 40 characters). If Google gave nothing usable, the start of the email address is used.
 */
export function displayNameFrom(name: string, email: string): string {
  const clean = (v: string) =>
    v
      .replace(/[<>\u0000-\u001F\u007F]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40)
      .trim();
  const fromName = clean(name);
  if (fromName.length >= 2) return fromName;
  const fromEmail = clean(email.split("@")[0] ?? "");
  return fromEmail.length >= 2 ? fromEmail : "Guest";
}
