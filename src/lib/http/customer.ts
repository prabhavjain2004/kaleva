import { cookies } from "next/headers";
import { serverEnv } from "../env";
import { AppError } from "../errors";
import {
  PARTICIPANT_COOKIE,
  PARTICIPANT_TTL_SECONDS,
  TABLE_CONTEXT_TTL_MS,
  TABLE_COOKIE,
  readTableContext,
  type TableContext,
} from "@/modules/orders";

/**
 * Cookies for customers at a table (Tech_4.4.2, Tech_4.5.4). Both are httpOnly, so page scripts can never read them. The table
 * cookie is a signed claim about where someone sits; the participant cookie is a random token that only the browser holds.
 */
function secure(): boolean {
  return serverEnv().APP_URL.startsWith("https://");
}

export async function readTableCookie(): Promise<TableContext | null> {
  return readTableContext((await cookies()).get(TABLE_COOKIE)?.value);
}

export async function requireTableCookie(): Promise<TableContext> {
  const ctx = await readTableCookie();
  if (!ctx) {
    throw new AppError("rule_violation", "Scan the table code again to continue.", {
      details: { reason: "table_context_missing" },
    });
  }
  return ctx;
}

export async function readParticipantCookie(): Promise<string | null> {
  return (await cookies()).get(PARTICIPANT_COOKIE)?.value ?? null;
}

export async function writeTableCookie(value: string): Promise<void> {
  (await cookies()).set(TABLE_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: secure(),
    path: "/",
    maxAge: Math.floor(TABLE_CONTEXT_TTL_MS / 1000),
  });
}

export async function writeParticipantCookie(token: string): Promise<void> {
  (await cookies()).set(PARTICIPANT_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secure(),
    path: "/",
    maxAge: PARTICIPANT_TTL_SECONDS,
  });
}

export const NO_STORE = { "Cache-Control": "no-store" } as const;
