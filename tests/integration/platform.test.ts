import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forTenant } from "@/modules/access";
import { listAuditLogs } from "@/modules/audit";
import {
  createPlatformAdmin,
  getPlatformSession,
  listTenantDirectory,
  openSupportAccess,
  platformSignInStep1,
  platformSignInStep2,
  platformSignOut,
  readTenantData,
  revokeSupportAccess,
} from "@/modules/platform";
import { resetMemoryRateLimits } from "@/lib/ratelimit";
import { totpCode } from "@/lib/totp";
import { AppError } from "@/lib/errors";
import { expectRejection } from "../support/assertions";
import { makeTenant, uniqueEmail, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { branches, supportAccessGrants } from "../support/tables";

const harness = withTestDatabase();
const meta = { ip: "203.0.113.50", userAgent: "vitest" };
const PASSWORD = "a very long platform password";
let A: Tenant;
let B: Tenant;
let admin: { id: string; email: string; secret: string };
let other: { id: string; email: string; secret: string };

async function make(label: string) {
  const email = uniqueEmail(label);
  const created = await createPlatformAdmin({ email, name: `Super ${label}`, password: PASSWORD });
  return { id: created.id, email, secret: created.totpSecret };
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

beforeAll(async () => {
  harness.db();
  A = await makeTenant("tenanta");
  B = await makeTenant("tenantb");
  admin = await make("root");
  other = await make("second");
}, 120_000);
beforeEach(() => resetMemoryRateLimits());

describe("Super Admin sign-in (two steps)", () => {
  it("needs the password and then the one-time code", async () => {
    const { pendingToken } = await platformSignInStep1(
      { email: admin.email, password: PASSWORD },
      meta,
    );
    // A password alone is not a session.
    await expect(getPlatformSession(pendingToken)).resolves.toBeNull();
    const done = await platformSignInStep2(pendingToken, totpCode(admin.secret), meta);
    await expect(getPlatformSession(done.token)).resolves.toMatchObject({ id: admin.id });
    // The step-one token cannot be used after step two.
    await expect(getPlatformSession(pendingToken)).resolves.toBeNull();
    await platformSignOut(done.token);
    await expect(getPlatformSession(done.token)).resolves.toBeNull();
  });

  it("gives one answer for a wrong password and an unknown email", async () => {
    const wrong = await platformSignInStep1(
      { email: admin.email, password: "wrong password!!" },
      meta,
    ).catch((e: AppError) => e);
    const unknown = await platformSignInStep1(
      { email: uniqueEmail("ghost"), password: "wrong password!!" },
      meta,
    ).catch((e: AppError) => e);
    expect((wrong as AppError).message).toBe((unknown as AppError).message);
  });

  it("rejects a wrong code and refuses to accept the same code twice", async () => {
    const fresh = await make("replay");
    const { pendingToken } = await platformSignInStep1(
      { email: fresh.email, password: PASSWORD },
      meta,
    );
    await expectApp(
      platformSignInStep2(pendingToken, "000000", meta),
      "unauthenticated",
      /code is not right/,
    );
    const now = Date.now();
    await platformSignInStep2(pendingToken, totpCode(fresh.secret, now), meta);
    const second = await platformSignInStep1({ email: fresh.email, password: PASSWORD }, meta);
    await expectApp(
      platformSignInStep2(second.pendingToken, totpCode(fresh.secret, now), meta),
      "unauthenticated",
    );
  });

  it("does not accept a restaurant account as a Super Admin, or a staff cookie as a platform session", async () => {
    await expectApp(
      platformSignInStep1({ email: A.owner.email, password: "correct horse battery staple" }, meta),
      "unauthenticated",
    );
    await expect(
      getPlatformSession("kaleva.session_token-value-that-is-long-enough"),
    ).resolves.toBeNull();
  });

  it("limits repeated attempts", async () => {
    let limited = false;
    for (let i = 0; i < 8; i++) {
      try {
        await platformSignInStep1(
          { email: admin.email, password: "wrong password!!" },
          { ...meta, ip: "203.0.113.77" },
        );
      } catch (e) {
        if ((e as AppError).code === "rate_limited") limited = true;
      }
    }
    expect(limited).toBe(true);
  });

  it("stores the one-time-code secret encrypted and the password hashed", async () => {
    const rows = await harness
      .db()
      .owner.db.execute(
        sql`select password_hash, totp_secret_enc from platform_admins where id = ${admin.id}`,
      );
    const row = rows.rows[0] as { password_hash: string; totp_secret_enc: string };
    expect(row.password_hash.startsWith("scrypt$")).toBe(true);
    expect(JSON.stringify(row)).not.toContain(admin.secret);
    expect(JSON.stringify(row)).not.toContain(PASSWORD);
  });
});

describe("audited access to a restaurant's data", () => {
  it("needs a real written reason", async () => {
    await expectApp(
      openSupportAccess(admin.id, "Root", { organizationId: A.orgId, reason: "short" }, meta),
      "validation_failed",
    );
  });

  it("opens read-only access, emails the Owner, and records it where the Owner can see it", async () => {
    const grant = await openSupportAccess(
      admin.id,
      "Root",
      { organizationId: A.orgId, reason: "Investigating a missing order report" },
      meta,
    );
    expect(grant.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(60 * 60_000 + 1000);
    const mail = harness.mail.sent.find(
      (m) => m.to === A.owner.email && m.tag === "support-access",
    );
    expect(mail?.text).toContain("Investigating a missing order report");
    const audit = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 50, action: "support_access.granted" }),
    );
    expect(audit.items[0]?.reason).toBe("Investigating a missing order report");
    expect(audit.items[0]?.actorType).toBe("platform");
    // Another restaurant sees nothing of it.
    const other = await forTenant(B.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 50, action: "support_access.granted" }),
    );
    expect(other.items).toHaveLength(0);
  });

  it("reads only the granted organisation, and audits every use", async () => {
    const grant = await openSupportAccess(
      admin.id,
      "Root",
      { organizationId: A.orgId, reason: "Checking outlet configuration" },
      meta,
    );
    const seen = await readTenantData(admin.id, grant.id, "outlets", async (tx) =>
      tx.select({ org: branches.organizationId }).from(branches),
    );
    expect(seen.length).toBe(2);
    expect(new Set(seen.map((s) => s.org))).toEqual(new Set([A.orgId]));
    const used = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 50, action: "support_access.used" }),
    );
    expect(used.items.length).toBeGreaterThan(0);
  });

  it("cannot write, even through a live grant", async () => {
    const grant = await openSupportAccess(
      admin.id,
      "Root",
      { organizationId: A.orgId, reason: "Verifying read-only behaviour" },
      meta,
    );
    await expectRejection(
      readTenantData(admin.id, grant.id, "attempted write", (tx) =>
        tx.update(branches).set({ name: "changed by support" }),
      ),
      /read-only|permission denied/i,
    );
  });

  it("refuses another Super Admin's grant, an expired grant and a revoked grant", async () => {
    const grant = await openSupportAccess(
      admin.id,
      "Root",
      { organizationId: A.orgId, reason: "Looking at a ticket for the owner" },
      meta,
    );
    await expectApp(
      readTenantData(other.id, grant.id, "borrowed", async () => 1),
      "forbidden",
    );
    await harness
      .db()
      .owner.db.update(supportAccessGrants)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(supportAccessGrants.id, grant.id));
    await expectApp(
      readTenantData(admin.id, grant.id, "late", async () => 1),
      "forbidden",
      /ended/,
    );
    const fresh = await openSupportAccess(
      admin.id,
      "Root",
      { organizationId: A.orgId, reason: "Second look after the fix" },
      meta,
    );
    await revokeSupportAccess(admin.id, fresh.id);
    await expectApp(
      readTenantData(admin.id, fresh.id, "after revoke", async () => 1),
      "forbidden",
    );
  });

  it("scopes a grant to its own organisation", async () => {
    const grant = await openSupportAccess(
      admin.id,
      "Root",
      { organizationId: B.orgId, reason: "Checking tenant bravo settings" },
      meta,
    );
    const seen = await readTenantData(admin.id, grant.id, "outlets", (tx) =>
      tx.select({ org: branches.organizationId }).from(branches),
    );
    expect(new Set(seen.map((s) => s.org))).toEqual(new Set([B.orgId]));
  });

  it("lists tenants by name and status only", async () => {
    const directory = await listTenantDirectory();
    expect(directory.map((d) => d.id)).toEqual(expect.arrayContaining([A.orgId, B.orgId]));
    expect(Object.keys(directory[0] ?? {}).sort()).toEqual(["createdAt", "id", "name", "status"]);
  });
});
