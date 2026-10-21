import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  getAuth,
  getStaffSessionFromHeaders,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  signInStaff,
  signUpStaff,
} from "@/modules/identity";
import { resetMemoryRateLimits } from "@/lib/ratelimit";
import { AppError } from "@/lib/errors";
import { accounts, sessions, users } from "../support/tables";
import { uniqueEmail } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
const ctx = (ip = "203.0.113.7") => ({ headers: new Headers({ "x-real-ip": ip }), ip });
const PASSWORD = "correct horse battery staple";

beforeAll(() => {
  harness.db();
});
beforeEach(() => {
  resetMemoryRateLimits();
});

function linkTo(email: string, tag: string): string {
  const m = [...harness.mail.sent].reverse().find((x) => x.to === email && x.tag === tag);
  if (!m) throw new Error(`no ${tag} email for ${email}`);
  const url = /https?:\/\/\S+/.exec(m.text)?.[0];
  if (!url) throw new Error("no link in email");
  return url;
}

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

/** Signs in through Better Auth and returns the cookie header a browser would send. */
async function cookieFor(email: string, password = PASSWORD): Promise<Headers> {
  const res = await getAuth().api.signInEmail({
    body: { email, password },
    headers: new Headers(),
    asResponse: true,
  });
  const cookies = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  return new Headers({ cookie: cookies });
}

async function registerAndVerify(label: string) {
  const email = uniqueEmail(label);
  await signUpStaff({ name: "Test Person", email, password: PASSWORD }, ctx());
  const url = new URL(linkTo(email, "verify-email"));
  await getAuth().api.verifyEmail({ query: { token: url.searchParams.get("token") ?? "" } });
  return email;
}

describe("sign-up and verification", () => {
  it("creates an unverified account and emails one link", async () => {
    const email = uniqueEmail("signup");
    expect(await signUpStaff({ name: "Asha Rao", email, password: PASSWORD }, ctx())).toEqual({
      email,
    });
    const link = linkTo(email, "verify-email");
    expect(link).toContain("/api/auth/verify-email?token=");
    const [u] = await harness.db().owner.db.select().from(users).where(eq(users.email, email));
    expect(u?.emailVerified).toBe(false);
  });

  it("gives the same answer when the address already has an account", async () => {
    const email = await registerAndVerify("dupe");
    const before = await harness.db().owner.db.select().from(users).where(eq(users.email, email));
    expect(
      await signUpStaff(
        { name: "Someone Else", email, password: "another long password 1" },
        ctx("203.0.113.8"),
      ),
    ).toEqual({ email });
    const after = await harness.db().owner.db.select().from(users).where(eq(users.email, email));
    expect(after).toHaveLength(1);
    expect(after[0]?.name).toBe(before[0]?.name);
  });

  it("rejects weak or malformed input with field errors", async () => {
    await expectApp(
      signUpStaff({ name: "A", email: "not-an-email", password: "short" }, ctx()),
      "validation_failed",
    );
  });

  it("stops an unverified account from signing in", async () => {
    const email = uniqueEmail("unverified");
    await signUpStaff({ name: "Un Verified", email, password: PASSWORD }, ctx());
    await expectApp(
      signInStaff({ email, password: PASSWORD }, ctx()),
      "forbidden",
      /Confirm your email first/,
    );
    await expect(getStaffSessionFromHeaders(new Headers())).resolves.toBeNull();
  });

  it("verifies on the first use and a replay does nothing", async () => {
    const email = uniqueEmail("once");
    await signUpStaff({ name: "Once Only", email, password: PASSWORD }, ctx());
    const token = new URL(linkTo(email, "verify-email")).searchParams.get("token") ?? "";
    await getAuth().api.verifyEmail({ query: { token } });
    const [u] = await harness.db().owner.db.select().from(users).where(eq(users.email, email));
    expect(u?.emailVerified).toBe(true);
    // The link is a signed token. Using it again changes nothing and cannot sign anyone in (braindump A13).
    const replay = await getAuth().api.verifyEmail({ query: { token } });
    expect((replay as { user?: unknown } | undefined)?.user ?? null).toBeNull();
  });

  it("does not store verification tokens in clear (Tech_1.1.2)", async () => {
    const email = uniqueEmail("hashed");
    await signUpStaff({ name: "Hashed Token", email, password: PASSWORD }, ctx());
    const token = new URL(linkTo(email, "verify-email")).searchParams.get("token") ?? "";
    const rows = await harness
      .db()
      .owner.db.execute(`select identifier, value from verifications` as never);
    expect(JSON.stringify(rows.rows)).not.toContain(token);
  });
});

describe("sign-in and sessions", () => {
  it("signs a verified person in and returns the same message for every wrong attempt", async () => {
    const email = await registerAndVerify("signin");
    await expect(signInStaff({ email, password: PASSWORD }, ctx())).resolves.toEqual({ ok: true });
    const wrong = await signInStaff({ email, password: "wrong password here" }, ctx()).catch(
      (e: AppError) => e,
    );
    const unknown = await signInStaff(
      { email: uniqueEmail("nobody"), password: "wrong password here" },
      ctx(),
    ).catch((e: AppError) => e);
    expect((wrong as AppError).message).toBe((unknown as AppError).message);
    expect((wrong as AppError).message).toBe(
      "The email or password is not right. Try again or reset your password.",
    );
  });

  it("validates the session on the server and ends it when it is revoked", async () => {
    const email = await registerAndVerify("session");
    const headers = await cookieFor(email);
    const session = await getStaffSessionFromHeaders(headers);
    expect(session?.user.email).toBe(email);
    await harness
      .db()
      .owner.db.delete(sessions)
      .where(eq(sessions.id, session?.sessionId ?? ""));
    await expect(getStaffSessionFromHeaders(headers)).resolves.toBeNull();
  });

  it("refuses a forged or foreign cookie", async () => {
    await expect(
      getStaffSessionFromHeaders(new Headers({ cookie: "kaleva.session_token=forged.value" })),
    ).resolves.toBeNull();
    // The platform cookie is never accepted as a staff credential.
    await expect(
      getStaffSessionFromHeaders(new Headers({ cookie: "kaleva_platform=abc" })),
    ).resolves.toBeNull();
  });

  it("limits repeated attempts on one account", async () => {
    const email = await registerAndVerify("ratelimit");
    let limited = false;
    for (let i = 0; i < 12; i++) {
      try {
        await signInStaff({ email, password: "wrong password here" }, ctx(`198.51.100.${i}`));
      } catch (e) {
        if ((e as AppError).code === "rate_limited") limited = true;
      }
    }
    expect(limited).toBe(true);
    await expectApp(
      signInStaff({ email, password: PASSWORD }, ctx("198.51.100.99")),
      "rate_limited",
      /Too many attempts/,
    );
  });
});

describe("password reset", () => {
  it("always answers the same, sends a link only for real accounts, and works once", async () => {
    const email = await registerAndVerify("reset");
    const headersBefore = await cookieFor(email);
    expect(await requestPasswordReset({ email }, ctx())).toEqual({ ok: true });
    expect(await requestPasswordReset({ email: uniqueEmail("ghost") }, ctx("203.0.113.9"))).toEqual(
      { ok: true },
    );
    const url = linkTo(email, "reset-password");
    const token = url.split("/reset-password/")[1]?.split("?")[0] ?? "";
    expect(token.length).toBeGreaterThan(10);
    await expect(
      resetPassword({ token, password: "brand new password 42" }, ctx()),
    ).resolves.toEqual({ ok: true });
    await expectApp(
      resetPassword({ token, password: "yet another password 7" }, ctx()),
      "validation_failed",
      /expired or was already used/,
    );
    await expectApp(
      signInStaff({ email, password: PASSWORD }, ctx("203.0.113.10")),
      "unauthenticated",
    );
    await expect(
      signInStaff({ email, password: "brand new password 42" }, ctx("203.0.113.11")),
    ).resolves.toEqual({ ok: true });
    // Resetting ends every earlier session.
    await expect(getStaffSessionFromHeaders(headersBefore)).resolves.toBeNull();
  });

  it("stores the password hashed", async () => {
    const email = await registerAndVerify("hashcheck");
    const [u] = await harness.db().owner.db.select().from(users).where(eq(users.email, email));
    const [a] = await harness
      .db()
      .owner.db.select()
      .from(accounts)
      .where(eq(accounts.userId, u?.id ?? ""));
    expect(a?.password).toBeTruthy();
    expect(a?.password).not.toContain(PASSWORD);
  });

  it("resends a verification link without saying whether the address exists", async () => {
    expect(await resendVerification({ email: uniqueEmail("nobody") }, ctx("203.0.113.12"))).toEqual(
      { ok: true },
    );
  });
});
