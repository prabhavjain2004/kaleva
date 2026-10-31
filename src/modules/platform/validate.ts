import type { z } from "zod";
import { AppError } from "@/lib/errors";

/**
 * Parses untrusted input for a platform service and turns a failure into the app's own validation error, with the words
 * for each field, instead of letting a raw schema error escape to the person.
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  message = "Check the details and try again.",
): z.infer<S> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fields: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? "form");
    (fields[key] ??= []).push(issue.message);
  }
  throw AppError.validation(message, fields);
}
