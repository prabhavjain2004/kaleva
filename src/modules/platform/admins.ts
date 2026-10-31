import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withPlatformRole } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { createPlatformAdmin } from "./auth";
import { parseInput } from "./validate";
import { hashPassword, verifyPassword } from "./passwords";
import { platformAdmins, platformSessions } from "./schema";

/**
 * Who may sign in to the platform console. Super Admins can add a colleague, turn an account off and on, end someone's
 * sign-ins and change their own password. Every change is audited. The last active Super Admin can never be turned off and
 * nobody can turn off their own account, so the console cannot lock itself out.
 */
export type AdminRow = {
  id: string;
  name: string;
  email: string;
  status: "active" | "disabled";
  createdAt: Date;
  lastSignInAt: Date | null;
  liveSessions: number;
};

export const listPlatformAdmins = defineService(
  "platform.listAdmins",
  async (): Promise<AdminRow[]> =>
    withPlatformRole({}, async (tx) => {
      const result = await tx.execute(sql`
        select a.id, a.name, a.email, a.status, a.created_at,
               (select max(s.created_at) from platform_sessions s where s.admin_id = a.id) as last_sign_in,
               (select count(*)::int from platform_sessions s where s.admin_id = a.id and s.expires_at > now()) as live
        from platform_admins a order by a.created_at`);
      return (result.rows as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        email: String(r.email),
        status: r.status === "disabled" ? "disabled" : "active",
        createdAt: new Date(String(r.created_at)),
        lastSignInAt: r.last_sign_in ? new Date(String(r.last_sign_in)) : null,
        liveSessions: Number(r.live ?? 0),
      }));
    }),
  { tenantScoped: false },
);

export const newAdminSchema = z.object({
  name: z.string().trim().min(2, "Enter a name.").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  password: z.string().min(12, "Use at least 12 characters.").max(200),
});

export const addPlatformAdmin = defineService(
  "platform.addAdmin",
  async (actorId: string, raw: unknown): Promise<{ id: string }> => {
    const parsed = newAdminSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppError.validation("Check the details and try again.", {
        form: parsed.error.issues.map((i) => i.message),
      });
    }
    const { id } = await createPlatformAdmin(parsed.data);
    await withPlatformRole({}, (tx) =>
      audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: actorId },
        action: "platform_admin.created",
        entity: { type: "platform_admin", id },
        // The password is never recorded.
        after: { email: parsed.data.email, name: parsed.data.name },
      }),
    );
    return { id };
  },
  { tenantScoped: false },
);

export const setAdminStatusSchema = z.object({
  adminId: z.uuid(),
  status: z.enum(["active", "disabled"]),
});

export const setPlatformAdminStatus = defineService(
  "platform.setAdminStatus",
  async (actorId: string, raw: unknown): Promise<void> => {
    const { adminId, status } = parseInput(setAdminStatusSchema, raw);
    if (adminId === actorId) throw AppError.rule("You cannot turn off your own account.");
    await withPlatformRole({}, async (tx) => {
      const [target] = await tx
        .select({
          id: platformAdmins.id,
          status: platformAdmins.status,
          email: platformAdmins.email,
        })
        .from(platformAdmins)
        .where(eq(platformAdmins.id, adminId))
        .for("update")
        .limit(1);
      if (!target) throw AppError.notFound("We could not find that Super Admin.");
      if (target.status === status) return;
      if (status === "disabled") {
        const [others] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(platformAdmins)
          .where(and(eq(platformAdmins.status, "active"), ne(platformAdmins.id, adminId)));
        if (!others || others.n < 1) {
          throw AppError.rule("This is the last active Super Admin, so it cannot be turned off.");
        }
      }
      await tx
        .update(platformAdmins)
        .set({ status, updatedAt: new Date() })
        .where(eq(platformAdmins.id, adminId));
      // A turned-off account is signed out at once; nothing may linger.
      if (status === "disabled") {
        await tx.delete(platformSessions).where(eq(platformSessions.adminId, adminId));
      }
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: actorId },
        action: "platform_admin.status_changed",
        entity: { type: "platform_admin", id: adminId },
        before: { status: target.status },
        after: { status, email: target.email },
      });
    });
  },
  { tenantScoped: false },
);

export const revokePlatformAdminSessions = defineService(
  "platform.revokeAdminSessions",
  async (actorId: string, adminId: string): Promise<void> => {
    parseInput(z.uuid(), adminId, "That is not a Super Admin.");
    await withPlatformRole({}, async (tx) => {
      await tx.delete(platformSessions).where(eq(platformSessions.adminId, adminId));
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: actorId },
        action: "platform_admin.sessions_revoked",
        entity: { type: "platform_admin", id: adminId },
      });
    });
  },
  { tenantScoped: false },
);

export const passwordChangeSchema = z.object({
  current: z.string().min(1, "Enter your current password.").max(200),
  next: z.string().min(12, "Use at least 12 characters.").max(200),
});

/** Changes the signed-in Super Admin's own password after checking the old one, and ends their other sign-ins. */
export const changeOwnPlatformPassword = defineService(
  "platform.changeOwnPassword",
  async (adminId: string, raw: unknown, keepTokenHash?: string): Promise<void> => {
    const parsed = passwordChangeSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppError.validation("Check the passwords and try again.", {
        form: parsed.error.issues.map((i) => i.message),
      });
    }
    const { current, next } = parsed.data;
    if (current === next)
      throw AppError.validation("Choose a new password, not the one you have now.");
    const newHash = await hashPassword(next);
    await withPlatformRole({}, async (tx) => {
      const [row] = await tx
        .select({ passwordHash: platformAdmins.passwordHash })
        .from(platformAdmins)
        .where(eq(platformAdmins.id, adminId))
        .for("update")
        .limit(1);
      if (!row || !(await verifyPassword(current, row.passwordHash))) {
        throw AppError.validation("Your current password is not right.");
      }
      await tx
        .update(platformAdmins)
        .set({ passwordHash: newHash, updatedAt: new Date() })
        .where(eq(platformAdmins.id, adminId));
      // Anyone else holding a sign-in made with the old password is signed out; this browser stays signed in.
      await tx
        .delete(platformSessions)
        .where(
          keepTokenHash
            ? and(
                eq(platformSessions.adminId, adminId),
                ne(platformSessions.tokenHash, keepTokenHash),
              )
            : eq(platformSessions.adminId, adminId),
        );
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "platform_admin.password_changed",
        entity: { type: "platform_admin", id: adminId },
      });
    });
  },
  { tenantScoped: false },
);
