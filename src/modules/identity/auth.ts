import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDbHandle } from "@/lib/db";
import type { DbHandle } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { sendEmail } from "@/lib/email";
import { resetPasswordMessage, verifyEmailMessage } from "@/lib/email/templates";
import { uuidv7 } from "@/lib/id";
import { accounts, sessions, users, verifications } from "./schema";

/**
 * Better Auth for core identity (Tech_1.1.1): email and password, sessions in the database so they
 * can be revoked, verification and reset links that are single use, expire and are stored hashed
 * (Tech_1.1.2). The organisation plugin is not used (see docs/adr/0001-tenancy-without-better-auth-plugin.md).
 *
 * Staff only. Super Admin and guests are separate realms with their own cookies and stores.
 *
 * "Continue with Google" is on only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are both set. Google confirms the
 * email address, so a Google account starts verified. A Google sign-in attaches itself to an account that already exists
 * for the same address only when that account's email is already verified. An unverified password account is never
 * linked, because someone who pre-registered an address with a password of their own could otherwise keep access after
 * the real owner signs in with Google.
 */
export const STAFF_COOKIE_PREFIX = "kaleva";
export const SESSION_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

/** Whether "Continue with Google" is configured, so pages know whether to show the button. */
export function googleSignInEnabled(): boolean {
  const env = serverEnv();
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function build(handle: DbHandle) {
  const env = serverEnv();
  const secure = env.NODE_ENV === "production" && env.APP_URL.startsWith("https://");
  return betterAuth({
    appName: "Kaleva",
    baseURL: env.APP_URL,
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(handle.db, {
      provider: "pg",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail(resetPasswordMessage({ to: user.email, name: user.name, url }));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(verifyEmailMessage({ to: user.email, name: user.name, url }));
      },
    },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              // Always offer the account picker, so a shared computer does not silently reuse the last account.
              prompt: "select_account" as const,
            },
          },
        }
      : {}),
    account: {
      accountLinking: { enabled: true, trustedProviders: [], requireLocalEmailVerified: true },
      encryptOAuthTokens: true,
    },
    // A return from Google that cannot be matched to a start (expired, forged) ends on the sign-in page, not a bare 404.
    onAPIError: { errorURL: "/sign-in" },
    verification: { storeIdentifier: "hashed" },
    session: {
      expiresIn: SESSION_MAX_AGE_SECONDS,
      updateAge: 12 * 60 * 60,
    },
    advanced: {
      cookiePrefix: STAFF_COOKIE_PREFIX,
      useSecureCookies: secure,
      database: { generateId: () => uuidv7() },
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
    plugins: [nextCookies()],
  });
}

export type StaffAuth = ReturnType<typeof build>;

const cache = new WeakMap<DbHandle, StaffAuth>();

/** The Better Auth instance for the current database handle (tests swap the handle). */
export function getAuth(): StaffAuth {
  const handle = getDbHandle();
  let auth = cache.get(handle);
  if (!auth) {
    auth = build(handle);
    cache.set(handle, auth);
  }
  return auth;
}
