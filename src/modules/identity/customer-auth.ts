import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDbHandle } from "@/lib/db";
import type { DbHandle } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { uuidv7 } from "@/lib/id";
import { googleSignInEnabled } from "./auth";
import { customerAccounts, customerSessions, customerUsers, customerVerifications } from "./schema";

/**
 * The customer realm (Tech_4.5.6): a second Better Auth instance with its own tables, its own cookie and its own address
 * (`/api/customer-auth`), so a staff session is never read as a customer session and the other way round. Google is the only way
 * in. There is no password, no email sign-up and no linking. The person is asked to sign in only when they place their first
 * order at a table, never while browsing.
 */
export const CUSTOMER_COOKIE_PREFIX = "kaleva_customer";
export const CUSTOMER_AUTH_PATH = "/api/customer-auth";
export const CUSTOMER_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Whether customers must sign in with Google to order. Off when the Google values are not set. */
export function customerSignInEnabled(): boolean {
  return googleSignInEnabled();
}

function build(handle: DbHandle) {
  const env = serverEnv();
  const secure = env.NODE_ENV === "production" && env.APP_URL.startsWith("https://");
  return betterAuth({
    appName: "Kaleva",
    baseURL: env.APP_URL,
    basePath: CUSTOMER_AUTH_PATH,
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(handle.db, {
      provider: "pg",
      schema: {
        user: customerUsers,
        session: customerSessions,
        account: customerAccounts,
        verification: customerVerifications,
      },
    }),
    emailAndPassword: { enabled: false },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              // A phone at a table may be shared, so always offer the account picker.
              prompt: "select_account" as const,
            },
          },
        }
      : {}),
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    // A return from Google that cannot be matched to a start (expired, forged) ends on the scan page, not a bare 404.
    onAPIError: { errorURL: "/scan" },
    verification: { storeIdentifier: "hashed" },
    session: { expiresIn: CUSTOMER_SESSION_MAX_AGE_SECONDS, updateAge: 24 * 60 * 60 },
    advanced: {
      cookiePrefix: CUSTOMER_COOKIE_PREFIX,
      useSecureCookies: secure,
      database: { generateId: () => uuidv7() },
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
    plugins: [nextCookies()],
  });
}

export type CustomerAuth = ReturnType<typeof build>;

const cache = new WeakMap<DbHandle, CustomerAuth>();

/** The customer Better Auth instance for the current database handle (tests swap the handle). */
export function getCustomerAuth(): CustomerAuth {
  const handle = getDbHandle();
  let auth = cache.get(handle);
  if (!auth) {
    auth = build(handle);
    cache.set(handle, auth);
  }
  return auth;
}
