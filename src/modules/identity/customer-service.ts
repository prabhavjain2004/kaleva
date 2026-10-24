import { eq } from "drizzle-orm";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { customerSignInEnabled, getCustomerAuth } from "./customer-auth";
import { customerUsers } from "./schema";

type Ctx = { headers: Headers; ip: string | null };

/** A customer who signed in with Google. The phone is the encrypted, unverified number they gave last time, if any. */
export type CustomerIdentity = {
  id: string;
  name: string;
  email: string;
  phoneEncrypted: string | null;
};

/** Where Google sends the customer back to: the table menu they came from, nowhere else. */
export const CUSTOMER_RETURN_PATH = /^\/t\/[A-Za-z0-9_-]{16,64}(\?test=1)?$/;

/**
 * The address to send the browser to so the customer can choose a Google account. Returning from Google lands on
 * `/api/customer-auth/callback/google`, which signs in (or creates the account) and then opens `next`. `next` must be a table
 * menu path. Any problem on the way back opens the same menu, so the cart is still there.
 */
export async function startCustomerGoogleSignIn(next: string, ctx: Ctx): Promise<{ url: string }> {
  if (!customerSignInEnabled()) {
    throw AppError.validation("Sign in with Google is not available right now.");
  }
  if (!CUSTOMER_RETURN_PATH.test(next)) throw AppError.validation("We could not start the sign-in.");
  await enforceRateLimit(RULES.customerGoogleStartByIp, ctx.ip ?? "unknown");
  try {
    const result = await getCustomerAuth().api.signInSocial({
      body: {
        provider: "google",
        callbackURL: next,
        newUserCallbackURL: next,
        errorCallbackURL: next,
      },
      headers: ctx.headers,
    });
    if (!result.url) throw new Error("no redirect address");
    return { url: result.url };
  } catch (error) {
    logger.warn("customer google sign-in could not start", {
      error: error instanceof Error ? error.message : "unknown",
    });
    throw AppError.validation("We could not reach Google. Try again.");
  }
}

/**
 * The signed-in customer for this request, or null. The session is checked in the database on every call, and an address Google
 * has not confirmed never gets one.
 */
export async function getCustomerFromHeaders(headers: Headers): Promise<CustomerIdentity | null> {
  if (!customerSignInEnabled()) return null;
  const result = await getCustomerAuth().api.getSession({ headers });
  if (!result?.session || !result.user.emailVerified) return null;
  const [row] = await withTransaction((tx) =>
    tx
      .select({ phoneEncrypted: customerUsers.phoneEncrypted })
      .from(customerUsers)
      .where(eq(customerUsers.id, result.user.id))
      .limit(1),
  );
  return {
    id: result.user.id,
    name: result.user.name,
    email: result.user.email,
    phoneEncrypted: row?.phoneEncrypted ?? null,
  };
}

/** Remembers the (encrypted, unverified) number so a returning customer is not asked for it again. */
export async function rememberCustomerPhone(userId: string, phoneEncrypted: string): Promise<void> {
  await withTransaction((tx) =>
    tx.update(customerUsers).set({ phoneEncrypted }).where(eq(customerUsers.id, userId)),
  );
}
