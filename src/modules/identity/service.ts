import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { logger } from "@/lib/observability/logger";
import { maskEmail } from "@/lib/observability/redact";
import { getAuth, googleSignInEnabled } from "./auth";
import { accounts, sessions, users } from "./schema";

/**
 * Staff authentication flows (Tech_1.1). Thin, validated wrappers around Better Auth that
 *  - rate limit by address and by account,
 *  - never reveal whether an email address is registered (PRD_1.1.2),
 *  - return one message for a wrong email or password.
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: "Enter an email address like name@restaurant.in." }));

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128, "Use 128 characters or fewer.");

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: emailSchema,
  password: passwordSchema,
});
export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const resetRequestSchema = z.object({ email: emailSchema });
export const resetSchema = z.object({
  token: z.string().min(10).max(200),
  password: passwordSchema,
});

/** A short, non-reversible id of an email for rate-limit keys, so no address is stored in the limiter. */
function emailKey(email: string): string {
  return createHash("sha256").update(email).digest("hex").slice(0, 24);
}

type Ctx = { headers: Headers; ip: string | null };

type AuthErrorShape = {
  status?: number | string;
  body?: { code?: string; message?: string };
  message?: string;
};

function authError(error: unknown): { code: string; message: string } {
  const e = error as AuthErrorShape;
  return { code: e.body?.code ?? "UNKNOWN", message: e.body?.message ?? e.message ?? "" };
}

export type SignUpResult = { email: string };

/**
 * Creates the account and sends the verification email. The result is the same whether or not
 * the address already has an account.
 */
export async function signUpStaff(input: unknown, ctx: Ctx): Promise<SignUpResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  const { name, email, password } = parsed.data;
  await enforceRateLimit(RULES.signUpByIp, ctx.ip ?? "unknown");
  try {
    await getAuth().api.signUpEmail({
      body: { name, email, password, callbackURL: "/app" },
      headers: ctx.headers,
    });
  } catch (error) {
    const { code } = authError(error);
    // Same answer for an address that already has an account.
    if (code !== "USER_ALREADY_EXISTS" && code !== "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
      logger.warn("sign-up failed", { code, email: maskEmail(email) });
      throw AppError.validation(
        "We could not create the account. Check the details and try again.",
      );
    }
  }
  return { email };
}

export async function signInStaff(input: unknown, ctx: Ctx): Promise<{ ok: true }> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  const { email, password } = parsed.data;
  await enforceRateLimit(RULES.signInByIp, ctx.ip ?? "unknown");
  await enforceRateLimit(RULES.signInByAccount, emailKey(email));
  try {
    await getAuth().api.signInEmail({ body: { email, password, callbackURL: "/app" }, headers: ctx.headers });
    return { ok: true };
  } catch (error) {
    const { code } = authError(error);
    if (code === "EMAIL_NOT_VERIFIED") {
      throw new AppError("forbidden", "Confirm your email first. We sent you a new link.", {
        details: { reason: "email_not_verified" },
      });
    }
    throw new AppError(
      "unauthenticated",
      "The email or password is not right. Try again or reset your password.",
    );
  }
}

/**
 * The address to send the browser to so the person can choose a Google account. Returning from Google lands on
 * `/api/auth/callback/google`, which signs in (or creates the account) and then opens `next`. `next` must already be a
 * safe same-site path. Any problem on the way back is shown on the sign-in page.
 */
export async function startGoogleSignIn(next: string, ctx: Ctx): Promise<{ url: string }> {
  if (!googleSignInEnabled()) {
    throw AppError.validation("Sign in with Google is not available right now. Use your email and password.");
  }
  await enforceRateLimit(RULES.googleStartByIp, ctx.ip ?? "unknown");
  try {
    const result = await getAuth().api.signInSocial({
      body: {
        provider: "google",
        callbackURL: next,
        newUserCallbackURL: next,
        errorCallbackURL: "/sign-in",
      },
      headers: ctx.headers,
    });
    if (!result.url) throw new Error("no redirect address");
    return { url: result.url };
  } catch (error) {
    logger.warn("google sign-in could not start", authError(error));
    throw AppError.validation("We could not reach Google. Try again, or use your email and password.");
  }
}

/** Always succeeds from the caller's point of view (UX_1.1.3: "If that email has an account..."). */
export async function requestPasswordReset(input: unknown, ctx: Ctx): Promise<{ ok: true }> {
  const parsed = resetRequestSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  await enforceRateLimit(RULES.passwordResetByIp, ctx.ip ?? "unknown");
  await enforceRateLimit(RULES.passwordResetByAccount, emailKey(parsed.data.email));
  try {
    await getAuth().api.requestPasswordReset({
      body: { email: parsed.data.email, redirectTo: "/reset-password" },
      headers: ctx.headers,
    });
  } catch (error) {
    logger.warn("password reset request failed", authError(error));
  }
  return { ok: true };
}

export async function resetPassword(input: unknown, ctx: Ctx): Promise<{ ok: true }> {
  const parsed = resetSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  await enforceRateLimit(RULES.passwordResetByIp, ctx.ip ?? "unknown");
  try {
    await getAuth().api.resetPassword({
      body: { newPassword: parsed.data.password, token: parsed.data.token },
      headers: ctx.headers,
    });
    return { ok: true };
  } catch {
    throw AppError.validation("This link has expired or was already used. Ask for a new one.");
  }
}

export async function resendVerification(input: unknown, ctx: Ctx): Promise<{ ok: true }> {
  const parsed = resetRequestSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  await enforceRateLimit(RULES.verificationResend, ctx.ip ?? "unknown");
  await enforceRateLimit(RULES.verificationResend, emailKey(parsed.data.email));
  try {
    await getAuth().api.sendVerificationEmail({
      body: { email: parsed.data.email, callbackURL: "/app" },
      headers: ctx.headers,
    });
  } catch (error) {
    logger.warn("verification resend failed", authError(error));
  }
  return { ok: true };
}

export async function signOutStaff(headers: Headers): Promise<void> {
  try {
    await getAuth().api.signOut({ headers });
  } catch {
    // Already signed out.
  }
}

export type StaffSession = {
  sessionId: string;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; name: string; email: string };
};

/**
 * The signed-in staff member for this request, or null. The session is checked in the database
 * on every call (so revocation is immediate) and an unverified account never gets one.
 */
export async function getStaffSessionFromHeaders(headers: Headers): Promise<StaffSession | null> {
  const result = await getAuth().api.getSession({ headers });
  if (!result?.session || !result.user.emailVerified) return null;
  return {
    sessionId: result.session.id,
    createdAt: new Date(result.session.createdAt),
    updatedAt: new Date(result.session.updatedAt),
    user: { id: result.user.id, name: result.user.name, email: result.user.email },
  };
}

/** Deletes every session of a person (deactivation with no other active membership, Tech_1.5.2). */
export async function revokeAllSessions(userId: string): Promise<number> {
  const rows = await withTransaction((tx) =>
    tx.delete(sessions).where(eq(sessions.userId, userId)).returning({ id: sessions.id }),
  );
  return rows.length;
}

export async function revokeSession(sessionId: string): Promise<void> {
  await withTransaction((tx) => tx.delete(sessions).where(eq(sessions.id, sessionId)));
}

let dummyHash: Promise<string> | null = null;

/**
 * Checks an email and password without signing anyone in, for a second person confirming something at the till (a manager
 * approving a discount). Returns the person's id, or null for any problem, so the caller can give one message for a wrong
 * email, a wrong password and an account that has no password. Wrong tries are rate limited per address.
 */
export async function verifyStaffPassword(email: string, password: string): Promise<string | null> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success || !password || password.length > 128) return null;
  await enforceRateLimit(RULES.approverByAccount, emailKey(parsed.data));
  const [row] = await withTransaction((tx) =>
    tx
      .select({ userId: users.id, hash: accounts.password })
      .from(users)
      .innerJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, "credential")))
      .where(eq(users.email, parsed.data))
      .limit(1),
  );
  const auth = await getAuth().$context;
  // Hash a stand-in when there is no account, so the answer takes about as long either way.
  dummyHash ??= auth.password.hash("no-such-account-password");
  const hash = row?.hash ?? (await dummyHash);
  const ok = await auth.password.verify({ hash, password });
  return row && ok ? row.userId : null;
}

export async function findUserByEmail(
  email: string,
): Promise<{ id: string; name: string; email: string } | null> {
  const [row] = await withTransaction((tx) =>
    tx
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1),
  );
  return row ?? null;
}

export async function getUser(
  userId: string,
): Promise<{ id: string; name: string; email: string } | null> {
  const [row] = await withTransaction((tx) =>
    tx
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );
  return row ?? null;
}

/**
 * Creates (or finds) an account for an invited person. The invitation link proves control of the
 * email address, so the account is created already verified. Used only by the invitation flow.
 */
export async function createVerifiedAccount(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ id: string }> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  const existing = await findUserByEmail(parsed.data.email);
  if (existing)
    throw AppError.conflict("This email already has an account. Sign in to accept the invitation.");
  const ctx = await getAuth().$context;
  const hash = await ctx.password.hash(parsed.data.password);
  // Written with our own tables so the account is created in one transaction, already verified.
  return withTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ name: parsed.data.name, email: parsed.data.email, emailVerified: true })
      .returning({ id: users.id });
    if (!user) throw new Error("User insert returned no row");
    await tx
      .insert(accounts)
      .values({ userId: user.id, accountId: user.id, providerId: "credential", password: hash });
    return { id: user.id };
  });
}

export function validationError(error: z.ZodError): AppError {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    (fields[key] ??= []).push(issue.message);
  }
  return AppError.validation("Check the highlighted fields and try again.", fields);
}

/** Names and emails for a list of people, for team screens. */
export async function getUsersByIds(
  ids: readonly string[],
): Promise<Map<string, { id: string; name: string; email: string }>> {
  if (ids.length === 0) return new Map();
  const rows = await withTransaction((tx) =>
    tx
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(inArray(users.id, [...ids])),
  );
  return new Map(rows.map((r) => [r.id, r]));
}
