import { count } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/auth/[...all]/route";
import { serverEnv } from "@/lib/env";
import { resetMemoryRateLimits } from "@/lib/ratelimit";
import { AppError } from "@/lib/errors";
import { getAuth, googleSignInEnabled, startGoogleSignIn } from "@/modules/identity";
import { accounts, users } from "../support/tables";
import { withTestDatabase } from "../support/harness";

// Test-only values. Read when the first Better Auth instance is built, so they are set before anything runs.
process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";

const harness = withTestDatabase();
const ctx = (ip = "203.0.113.50") => ({ headers: new Headers({ "x-real-ip": ip }), ip });

beforeAll(() => {
  harness.db();
});
beforeEach(() => {
  resetMemoryRateLimits();
});

async function rowCounts() {
  const db = harness.db().owner.db;
  const [u] = await db.select({ n: count() }).from(users);
  const [a] = await db.select({ n: count() }).from(accounts);
  return { users: u?.n ?? 0, accounts: a?.n ?? 0 };
}

describe("Continue with Google", () => {
  it("is on when both Google values are set", () => {
    expect(googleSignInEnabled()).toBe(true);
  });

  it("sends the browser to Google's account picker and back to our callback", async () => {
    const { url } = await startGoogleSignIn("/app", ctx());
    const google = new URL(url);
    expect(google.origin).toBe("https://accounts.google.com");
    expect(google.searchParams.get("client_id")).toBe(process.env.GOOGLE_CLIENT_ID);
    expect(google.searchParams.get("redirect_uri")).toBe(
      `${serverEnv().APP_URL}/api/auth/callback/google`,
    );
    expect(google.searchParams.get("scope")).toContain("email");
    expect(google.searchParams.get("prompt")).toBe("select_account");
    // The state ties the return trip to this start, so a forged callback is refused.
    expect(google.searchParams.get("state")?.length).toBeGreaterThan(10);
  });

  it("limits how often one address can start it", async () => {
    for (let i = 0; i < 20; i++) await startGoogleSignIn("/app", ctx("203.0.113.51"));
    await expect(startGoogleSignIn("/app", ctx("203.0.113.51"))).rejects.toBeInstanceOf(AppError);
    // Another address is not affected.
    await expect(startGoogleSignIn("/app", ctx("203.0.113.52"))).resolves.toHaveProperty("url");
  });

  it("refuses a callback that did not start here, and creates nothing", async () => {
    const before = await rowCounts();
    const res = await GET(
      new Request(`${serverEnv().APP_URL}/api/auth/callback/google?code=forged&state=forged`),
    );
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    // Back to our own sign-in page, with a reason, never to a bare error address.
    expect(res.headers.get("location")).toMatch(/\/sign-in\?error=/);
    expect(res.headers.getSetCookie().join(";")).not.toContain("session_token");
    await expect(rowCounts()).resolves.toEqual(before);
  });

  it("keeps every other Better Auth address closed", async () => {
    for (const path of [
      "/api/auth/sign-in/social",
      "/api/auth/callback/github",
      "/api/auth/list-accounts",
      "/api/auth/link-social",
      "/api/auth/get-session",
    ]) {
      const res = await GET(new Request(`${serverEnv().APP_URL}${path}`));
      expect(res.status, path).toBe(404);
    }
  });

  it("links a Google sign-in only to an account whose email is already verified", () => {
    const linking = getAuth().options.account?.accountLinking;
    expect(linking?.enabled).toBe(true);
    // An unverified password account (someone pre-registering an address) is never linked.
    expect(linking?.requireLocalEmailVerified).toBe(true);
  });
});
