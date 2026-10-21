import { and, eq, gt, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { decrypt, encrypt, hashToken, randomToken } from "@/lib/crypto";
import { withPlatformRole } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { createHash } from "node:crypto";
import { generateTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";
import { audit } from "@/modules/audit";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./passwords";
import { platformAdmins, platformSessions } from "./schema";

/**
 * The platform realm (Tech_1.6.1, HLD_1.1.1). Super Admins sign in separately from restaurants, in two
 * steps: password, then a one-time code from an authenticator app. Its cookie, tables and checks share
 * nothing with the staff realm, so a staff credential is never accepted here and the reverse.
 */
export const PLATFORM_COOKIE = "kaleva_platform";
const PENDING_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export type PlatformAdmin = { id: string; email: string; name: string };

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

function accountKey(email: string): string {
  return createHash("sha256").update(email).digest("hex").slice(0, 24);
}

type Meta = { ip: string | null; userAgent: string | null };

/** Creates a Super Admin. Run by an operator from a script: there is no sign-up in the product. */
export async function createPlatformAdmin(input: {
  email: string;
  name: string;
  password: string;
  totpSecret?: string;
}): Promise<{ id: string; totpSecret: string; otpauthUri: string }> {
  const email = input.email.trim().toLowerCase();
  if (input.password.length < 12)
    throw AppError.validation("Use at least 12 characters for a Super Admin password.");
  const totpSecret = input.totpSecret ?? generateTotpSecret();
  const passwordHash = await hashPassword(input.password);
  const enc = encrypt(totpSecret, serverEnv().DATA_ENCRYPTION_KEY, "platform-totp");
  const id = await withPlatformRole({}, async (tx) => {
    const [row] = await tx
      .insert(platformAdmins)
      .values({ email, name: input.name, passwordHash, totpSecretEnc: enc })
      .onConflictDoNothing({ target: platformAdmins.email })
      .returning({ id: platformAdmins.id });
    if (!row) throw AppError.conflict("A Super Admin with that email already exists.");
    return row.id;
  });
  return { id, totpSecret, otpauthUri: otpauthUri(totpSecret, email) };
}

/**
 * Step one: check the password. Always takes the same time and gives the same answer for an
 * unknown email and a wrong password. Returns a short-lived token that is only good for step two.
 */
export async function platformSignInStep1(
  raw: unknown,
  meta: Meta,
): Promise<{ pendingToken: string }> {
  const parsed = credentialsSchema.safeParse(raw);
  const generic = new AppError("unauthenticated", "The email or password is not right.");
  if (!parsed.success) throw generic;
  const { email, password } = parsed.data;
  await enforceRateLimit(RULES.platformSignIn, meta.ip ?? "unknown");
  await enforceRateLimit(RULES.platformSignIn, accountKey(email));

  const admin = await withPlatformRole({}, async (tx) => {
    const [row] = await tx
      .select()
      .from(platformAdmins)
      .where(eq(platformAdmins.email, email))
      .limit(1);
    return row ?? null;
  });
  const ok = await verifyPassword(password, admin?.passwordHash ?? DUMMY_HASH);
  if (!admin || admin.status !== "active" || !ok) {
    await withPlatformRole({}, (tx) =>
      audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: admin?.id ?? null },
        action: "platform.sign_in_failed",
        entity: { type: "platform_admin", id: admin?.id ?? null },
        after: { stage: "password" },
        ip: meta.ip,
        userAgent: meta.userAgent,
      }),
    );
    throw generic;
  }
  const token = randomToken(32);
  await withPlatformRole({}, (tx) =>
    tx.insert(platformSessions).values({
      adminId: admin.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + PENDING_TTL_MS),
      ip: meta.ip,
      userAgent: meta.userAgent,
    }),
  );
  return { pendingToken: token };
}

/** Step two: the one-time code. A code works once: its time step must be newer than the last one used. */
export async function platformSignInStep2(
  pendingToken: string,
  code: string,
  meta: Meta,
): Promise<{ token: string; admin: PlatformAdmin }> {
  const generic = new AppError(
    "unauthenticated",
    "That code is not right. Check the time on your phone and try again.",
  );
  await enforceRateLimit(RULES.platformSignIn, meta.ip ?? "unknown");
  const tokenHash = hashToken(pendingToken);
  return withPlatformRole({}, async (tx) => {
    const [session] = await tx
      .select()
      .from(platformSessions)
      .where(
        and(eq(platformSessions.tokenHash, tokenHash), gt(platformSessions.expiresAt, new Date())),
      )
      .limit(1);
    if (!session || session.mfaVerifiedAt) throw generic;
    const [admin] = await tx
      .select()
      .from(platformAdmins)
      .where(eq(platformAdmins.id, session.adminId))
      .limit(1);
    if (!admin || admin.status !== "active") throw generic;
    const secret = decrypt(admin.totpSecretEnc, serverEnv().DATA_ENCRYPTION_KEY, "platform-totp");
    const result = verifyTotp(secret, code);
    if (!result.ok || result.step <= admin.totpLastStep) {
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: admin.id },
        action: "platform.sign_in_failed",
        entity: { type: "platform_admin", id: admin.id },
        after: { stage: "code" },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw generic;
    }
    const fresh = randomToken(32);
    await tx
      .update(platformAdmins)
      .set({ totpLastStep: result.step, updatedAt: new Date() })
      .where(eq(platformAdmins.id, admin.id));
    // Replace the pending token with a full session token so the one used in step one cannot be reused.
    await tx
      .update(platformSessions)
      .set({
        tokenHash: hashToken(fresh),
        mfaVerifiedAt: new Date(),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        updatedAt: new Date(),
      })
      .where(eq(platformSessions.id, session.id));
    await audit(tx, {
      organizationId: null,
      actor: { type: "platform", id: admin.id },
      action: "platform.sign_in",
      entity: { type: "platform_admin", id: admin.id },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return { token: fresh, admin: { id: admin.id, email: admin.email, name: admin.name } };
  });
}

/** The Super Admin for a cookie token, or null. Only a session that completed both steps counts. */
export async function getPlatformSession(token: string | undefined): Promise<PlatformAdmin | null> {
  if (!token || token.length < 20) return null;
  return withPlatformRole({}, async (tx) => {
    const [row] = await tx
      .select({
        id: platformAdmins.id,
        email: platformAdmins.email,
        name: platformAdmins.name,
        status: platformAdmins.status,
      })
      .from(platformSessions)
      .innerJoin(platformAdmins, eq(platformAdmins.id, platformSessions.adminId))
      .where(
        and(
          eq(platformSessions.tokenHash, hashToken(token)),
          isNotNull(platformSessions.mfaVerifiedAt),
          gt(platformSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return row && row.status === "active" ? { id: row.id, email: row.email, name: row.name } : null;
  });
}

export async function platformSignOut(token: string | undefined): Promise<void> {
  if (!token) return;
  await withPlatformRole({}, (tx) =>
    tx.delete(platformSessions).where(eq(platformSessions.tokenHash, hashToken(token))),
  );
}
