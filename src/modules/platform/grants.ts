import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { withPlatformRole } from "@/lib/db/scope";
import { sendEmail } from "@/lib/email";
import { supportAccessMessage } from "@/lib/email/templates";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { formatInZone } from "@/lib/time";
import { audit } from "@/modules/audit";
import { supportAccessGrants } from "./schema";
import { organizations as organizationsTable } from "../tenancy/schema";
import { organizationMemberships } from "../tenancy/schema";
import { users } from "../identity/schema";

/**
 * Audited access to tenant data (Tech_1.6.2, Tech_1.6.3). A Super Admin reads a restaurant's private
 * data only through a live grant: a written reason, at most one hour, read-only. Every grant and
 * every use is audited under the restaurant's own organisation, so its Owner can see it, and the
 * Owner is emailed when access opens. There is no general-purpose bypass.
 */
export const MAX_GRANT_MINUTES = 60;

export const grantInputSchema = z.object({
  organizationId: z.uuid(),
  reason: z.string().trim().min(10, "Write a reason of at least 10 characters.").max(500),
});

export type SupportGrant = { id: string; organizationId: string; expiresAt: Date };

export const openSupportAccess = defineService(
  "platform.openSupportAccess",
  async (
    adminId: string,
    adminName: string,
    raw: unknown,
    meta: { ip?: string | null } = {},
  ): Promise<SupportGrant> => {
    const parsed = grantInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppError.validation("Check the reason and try again.", {
        reason: parsed.error.issues.map((i) => i.message),
      });
    }
    const { organizationId, reason } = parsed.data;
    const expiresAt = new Date(Date.now() + MAX_GRANT_MINUTES * 60_000);
    const result = await withPlatformRole({ orgId: organizationId }, async (tx) => {
      const [org] = await tx
        .select({ id: organizationsTable.id, name: organizationsTable.name })
        .from(organizationsTable)
        .where(eq(organizationsTable.id, organizationId))
        .limit(1);
      if (!org) throw AppError.notFound("We could not find that restaurant.");
      const [grant] = await tx
        .insert(supportAccessGrants)
        .values({ adminId, organizationId, reason, expiresAt })
        .returning({ id: supportAccessGrants.id });
      if (!grant) throw new Error("Grant insert returned no row");
      await audit(tx, {
        organizationId,
        actor: { type: "platform", id: adminId },
        action: "support_access.granted",
        entity: { type: "support_access_grant", id: grant.id },
        reason,
        after: { expiresAt: expiresAt.toISOString(), scope: "read" },
        ip: meta.ip ?? null,
      });
      const [owner] = await tx
        .select({ email: users.email })
        .from(organizationMemberships)
        .innerJoin(users, eq(users.id, organizationMemberships.userId))
        .where(
          and(
            eq(organizationMemberships.isOwner, true),
            eq(organizationMemberships.status, "active"),
          ),
        )
        .limit(1);
      return { grantId: grant.id, orgName: org.name, ownerEmail: owner?.email ?? null };
    });
    // The Owner is told that access opened. A mail failure never blocks or hides the grant: it stays audited.
    if (result.ownerEmail) {
      await sendEmail(
        supportAccessMessage({
          to: result.ownerEmail,
          restaurant: result.orgName,
          adminName,
          reason,
          expiresAt: formatInZone(expiresAt),
        }),
      );
      await withPlatformRole({ orgId: organizationId }, (tx) =>
        tx
          .update(supportAccessGrants)
          .set({ ownerNotifiedAt: new Date() })
          .where(eq(supportAccessGrants.id, result.grantId)),
      );
    }
    return { id: result.grantId, organizationId, expiresAt };
  },
  { tenantScoped: false },
);

async function requireLiveGrant(tx: Tx, adminId: string, grantId: string) {
  const [grant] = await tx
    .select()
    .from(supportAccessGrants)
    .where(
      and(
        eq(supportAccessGrants.id, grantId),
        eq(supportAccessGrants.adminId, adminId),
        isNull(supportAccessGrants.revokedAt),
        gt(supportAccessGrants.expiresAt, new Date()),
      ),
    )
    .limit(1);
  // Expired, revoked, someone else's and unknown all look the same.
  if (!grant)
    throw AppError.forbidden("This support access has ended. Open it again with a reason.");
  return grant;
}

/**
 * Reads tenant data through a live grant. `purpose` names what is being read so the audit row says so.
 * `fn` runs as the platform role, scoped to the granted organisation, in a read-only transaction.
 */
export async function readTenantData<T>(
  adminId: string,
  grantId: string,
  purpose: string,
  fn: (tx: Tx, organizationId: string) => Promise<T>,
): Promise<T> {
  // First transaction: verify the grant and write the audit row. Audit is written even if the read fails.
  const grant = await withPlatformRole({}, async (tx) => {
    const g = await requireLiveGrant(tx, adminId, grantId);
    await audit(tx, {
      organizationId: g.organizationId,
      actor: { type: "platform", id: adminId },
      action: "support_access.used",
      entity: { type: "support_access_grant", id: grantId },
      after: { purpose },
    });
    return g;
  });
  // Second transaction: read-only, scoped to the granted organisation, grant checked again.
  return withPlatformRole({ orgId: grant.organizationId, readOnly: true }, async (tx) => {
    await requireLiveGrant(tx, adminId, grantId);
    return fn(tx, grant.organizationId);
  });
}

export const revokeSupportAccess = defineService(
  "platform.revokeSupportAccess",
  async (adminId: string, grantId: string): Promise<void> => {
    await withPlatformRole({}, async (tx) => {
      const [grant] = await tx
        .update(supportAccessGrants)
        .set({ revokedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(supportAccessGrants.id, grantId),
            eq(supportAccessGrants.adminId, adminId),
            isNull(supportAccessGrants.revokedAt),
          ),
        )
        .returning({
          id: supportAccessGrants.id,
          organizationId: supportAccessGrants.organizationId,
        });
      if (!grant) throw AppError.notFound("We could not find that support access.");
      await audit(tx, {
        organizationId: grant.organizationId,
        actor: { type: "platform", id: adminId },
        action: "support_access.revoked",
        entity: { type: "support_access_grant", id: grant.id },
      });
    });
  },
  { tenantScoped: false },
);

export type DirectoryRow = { id: string; name: string; status: string; createdAt: Date };

/** The tenant directory: names and status only. Private data needs a grant. */
export async function listTenantDirectory(): Promise<DirectoryRow[]> {
  return withPlatformRole({}, (tx) =>
    tx
      .select({
        id: organizationsTable.id,
        name: organizationsTable.name,
        status: organizationsTable.status,
        createdAt: organizationsTable.createdAt,
      })
      .from(organizationsTable)
      .orderBy(desc(organizationsTable.createdAt))
      .limit(200),
  );
}
