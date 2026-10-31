import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, asc, eq } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { getUsersByIds } from "@/modules/identity";
import { organizationMemberships } from "@/modules/tenancy/schema";
import { can, type TenantContext } from "./evaluate";
import { forTenant } from "./context";
import { staffPins } from "./schema";

/**
 * PINs for shared devices (PRD section 2.1 C). A PIN is four to six digits, stored only as a salted scrypt hash. Five wrong
 * guesses lock that person's PIN for fifteen minutes, so a short PIN cannot be walked through. Admins never have a PIN: they
 * sign in with their password. Setting a PIN needs permission to manage the team; using one needs only the PIN.
 */
export const PIN_PATTERN = /^\d{4,6}$/;
export const MAX_FAILED_PINS = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pin, salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", N, R, P, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

export async function verifyPinHash(pin: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(pin, Buffer.from(salt, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function needManageTeam(ctx: TenantContext): void {
  if (ctx.kind !== "admin" && !can(ctx, "staff.manage")) {
    throw AppError.forbidden("You do not have permission to manage the team.");
  }
}

async function activeStaffMember(
  tx: Parameters<Parameters<typeof forTenant>[1]>[0],
  organizationId: string,
  userId: string,
) {
  const [m] = await tx
    .select({ userId: organizationMemberships.userId, kind: organizationMemberships.kind, status: organizationMemberships.status })
    .from(organizationMemberships)
    .where(and(eq(organizationMemberships.organizationId, organizationId), eq(organizationMemberships.userId, userId)))
    .limit(1);
  return m && m.status === "active" ? m : null;
}

export type PinStatusRow = { userId: string; name: string; hasPin: boolean };

/** Every active staff member (not Admins) and whether they have a PIN yet. For the person who manages the team. */
export const listPinStatus = defineService("access.listPinStatus", async (ctx: TenantContext): Promise<PinStatusRow[]> => {
  needManageTeam(ctx);
  return forTenant(ctx, async (tx) => {
    const members = await tx
      .select({ userId: organizationMemberships.userId })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, ctx.orgId),
          eq(organizationMemberships.status, "active"),
          eq(organizationMemberships.kind, "staff"),
        ),
      );
    const pins = await tx.select({ userId: staffPins.userId }).from(staffPins).where(eq(staffPins.organizationId, ctx.orgId));
    const withPin = new Set(pins.map((p) => p.userId));
    const names = await getUsersByIds(members.map((m) => m.userId));
    return members
      .map((m) => ({ userId: m.userId, name: names.get(m.userId)?.name ?? "Unknown", hasPin: withPin.has(m.userId) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
});

export const setStaffPin = defineService(
  "access.setStaffPin",
  async (ctx: TenantContext, userId: string, pin: string): Promise<void> => {
    needManageTeam(ctx);
    if (!PIN_PATTERN.test(pin)) {
      throw AppError.validation("Use a PIN of 4 to 6 digits.", { pin: ["Use a PIN of 4 to 6 digits."] });
    }
    const pinHash = await hashPin(pin);
    await forTenant(ctx, async (tx) => {
      const member = await activeStaffMember(tx, ctx.orgId, userId);
      if (!member) throw AppError.notFound("We could not find that team member.");
      if (member.kind !== "staff") {
        throw AppError.rule("Admins sign in with their password, so they do not use a PIN.");
      }
      await tx
        .insert(staffPins)
        .values({ organizationId: ctx.orgId, userId, pinHash, setBy: ctx.userId })
        .onConflictDoUpdate({
          target: [staffPins.organizationId, staffPins.userId],
          set: { pinHash, failedAttempts: 0, lockedUntil: null, setBy: ctx.userId, updatedAt: new Date() },
        });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "staff_pin.set",
        entity: { type: "user", id: userId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export const clearStaffPin = defineService("access.clearStaffPin", async (ctx: TenantContext, userId: string): Promise<void> => {
  needManageTeam(ctx);
  await forTenant(ctx, async (tx) => {
    const removed = await tx
      .delete(staffPins)
      .where(and(eq(staffPins.organizationId, ctx.orgId), eq(staffPins.userId, userId)))
      .returning({ id: staffPins.id });
    if (removed.length === 0) return;
    await audit(tx, {
      organizationId: ctx.orgId,
      actor: { type: "staff", id: ctx.userId },
      action: "staff_pin.cleared",
      entity: { type: "user", id: userId },
      requestId: ctx.requestId ?? null,
    });
  });
});

export type SwitchableStaff = { userId: string; name: string };

/** The names a person can tap on the shared device: staff of this restaurant who have a PIN. Names only. */
export const listSwitchableStaff = defineService(
  "access.listSwitchableStaff",
  async (ctx: TenantContext): Promise<SwitchableStaff[]> =>
    forTenant(ctx, async (tx) => {
      const rows = await tx
        .select({ userId: staffPins.userId })
        .from(staffPins)
        .innerJoin(
          organizationMemberships,
          and(
            eq(organizationMemberships.userId, staffPins.userId),
            eq(organizationMemberships.organizationId, staffPins.organizationId),
          ),
        )
        .where(
          and(
            eq(staffPins.organizationId, ctx.orgId),
            eq(organizationMemberships.status, "active"),
            eq(organizationMemberships.kind, "staff"),
          ),
        )
        .orderBy(asc(staffPins.userId));
      const names = await getUsersByIds(rows.map((r) => r.userId));
      return rows
        .map((r) => ({ userId: r.userId, name: names.get(r.userId)?.name ?? "Unknown" }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }),
);

const WRONG = "That PIN is not right.";

type PinCheck = { ok: true; user: SwitchableStaff } | { ok: false; error: AppError };

/**
 * Checks a PIN for the person named. Every failure says the same thing, so nothing reveals who has a PIN. Returns the person
 * only when the PIN is right, they are active staff and the PIN is not locked. A wrong guess is counted and saved, so the
 * counter moves even though the call then fails (an error inside the transaction would undo it).
 */
export const verifyStaffPin = defineService(
  "access.verifyStaffPin",
  async (ctx: TenantContext, input: { userId: string; pin: string }): Promise<SwitchableStaff> => {
    if (!PIN_PATTERN.test(input.pin)) throw AppError.validation(WRONG, { pin: [WRONG] });
    const result = await forTenant(ctx, async (tx): Promise<PinCheck> => {
      const [row] = await tx
        .select()
        .from(staffPins)
        .where(and(eq(staffPins.organizationId, ctx.orgId), eq(staffPins.userId, input.userId)))
        .for("update")
        .limit(1);
      const member = row ? await activeStaffMember(tx, ctx.orgId, input.userId) : null;
      if (!row || !member || member.kind !== "staff") return { ok: false, error: AppError.validation(WRONG, { pin: [WRONG] }) };
      const now = new Date();
      if (row.lockedUntil && row.lockedUntil > now) {
        const minutes = Math.max(1, Math.ceil((row.lockedUntil.getTime() - now.getTime()) / 60_000));
        return {
          ok: false,
          error: AppError.rule(`Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, {
            retryAfterSec: minutes * 60,
          }),
        };
      }
      if (!(await verifyPinHash(input.pin, row.pinHash))) {
        const failed = row.failedAttempts + 1;
        const lock = failed >= MAX_FAILED_PINS;
        await tx
          .update(staffPins)
          .set({
            failedAttempts: lock ? 0 : failed,
            lockedUntil: lock ? new Date(now.getTime() + PIN_LOCK_MS) : null,
            updatedAt: now,
          })
          .where(eq(staffPins.id, row.id));
        return { ok: false, error: AppError.validation(WRONG, { pin: [WRONG] }) };
      }
      if (row.failedAttempts > 0 || row.lockedUntil) {
        await tx.update(staffPins).set({ failedAttempts: 0, lockedUntil: null, updatedAt: now }).where(eq(staffPins.id, row.id));
      }
      const names = await getUsersByIds([input.userId]);
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "staff.switched",
        entity: { type: "user", id: input.userId },
        requestId: ctx.requestId ?? null,
      });
      return { ok: true, user: { userId: input.userId, name: names.get(input.userId)?.name ?? "Unknown" } };
    });
    if (!result.ok) throw result.error;
    return result.user;
  },
);
