import { and, eq, gt, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { encrypt, hashToken, randomToken } from "@/lib/crypto";
import { withPlatformRole } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { createHash } from "node:crypto";
import { generateTotpSecret } from "@/lib/totp";
import { audit } from "@/modules/audit";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./passwords";
import { platformAdmins, platformSessions } from "./schema";

/**
 * The platform realm (Tech_1.6.1, HLD_1.1.1). Super Admins sign in separately from restaurants, with an
 * email and password only (no authenticator step). Its cookie, tables and checks share nothing with the
 * staff realm, so a staff credential is never accepted here and the reverse.
 */
export const PLATFORM_COOKIE = "kaleva_platform";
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
}): Promise<{ id: string }> {
  const email = input.email.trim().toLowerCase();
  if (input.password.length < 12)
    throw AppError.validation("Use at least 12 characters for a Super Admin password.");
  const passwordHash = await hashPassword(input.password);
  // The column is still NOT NULL and sign-in no longer reads it, so store a secret nobody is ever shown.
  const enc = encrypt(generateTotpSecret(), serverEnv().DATA_ENCRYPTION_KEY, "platform-totp");
  const id = await withPlatformRole({}, async (tx) => {
    const [row] = await tx
      .insert(platformAdmins)
      .values({ email, name: input.name, passwordHash, totpSecretEnc: enc })
      .onConflictDoNothing({ target: platformAdmins.email })
      .returning({ id: platformAdmins.id });
    if (!row) throw AppError.conflict("A Super Admin with that email already exists.");
    return row.id;
  });
  return { id };
}

/**
 * Checks the email and password and opens a session. Always takes the same time and gives the same
 * answer for an unknown email and a wrong password.
 */
export async function platformSignIn(
  raw: unknown,
  meta: Meta,
): Promise<{ token: string; admin: PlatformAdmin }> {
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
  await withPlatformRole({}, async (tx) => {
    await tx.insert(platformSessions).values({
      adminId: admin.id,
      tokenHash: hashToken(token),
      // mfaVerifiedAt is what getPlatformSession checks; with no second step it is set at sign-in.
      mfaVerifiedAt: new Date(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    await audit(tx, {
      organizationId: null,
      actor: { type: "platform", id: admin.id },
      action: "platform.sign_in",
      entity: { type: "platform_admin", id: admin.id },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  });
  return { token, admin: { id: admin.id, email: admin.email, name: admin.name } };
}

/** The Super Admin for a cookie token, or null. */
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
