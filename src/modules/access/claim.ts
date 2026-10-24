import { and, eq, gt, isNull } from "drizzle-orm";
import { withScope } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { joinFromInvitation } from "./join";
import { invitations } from "./schema";

/**
 * Accepting by signing in. A staff session only exists for a verified email address, so a person who signs in (with Google or a
 * password) and has invitations waiting for that address joins those restaurants straight away, without opening the emailed
 * link. The link still works and does the same thing. The address always comes from the verified account, never from a request.
 * One invitation failing never blocks the sign-in, and each is claimed on its own so a retry cannot join twice.
 */
export const claimPendingInvitations = defineService(
  "access.claimPendingInvitations",
  async (user: { id: string; email: string }): Promise<{ organizationIds: string[] }> => {
    const email = user.email.trim().toLowerCase();
    const scope = { inviteEmail: email, userId: user.id } as const;
    const waiting = await withScope(scope, (tx) =>
      tx
        .select({ id: invitations.id })
        .from(invitations)
        .where(
          and(
            isNull(invitations.usedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, new Date()),
          ),
        ),
    );
    const joined: string[] = [];
    for (const { id } of waiting) {
      try {
        const organizationId = await withScope(scope, async (tx) => {
          // Claim it atomically so two sign-ins at once cannot both succeed.
          const [claimed] = await tx
            .update(invitations)
            .set({ usedAt: new Date() })
            .where(
              and(
                eq(invitations.id, id),
                isNull(invitations.usedAt),
                isNull(invitations.revokedAt),
                gt(invitations.expiresAt, new Date()),
              ),
            )
            .returning();
          if (!claimed) return null;
          const result = await joinFromInvitation(tx, claimed, user.id, "email");
          return result === "joined" ? claimed.organizationId : null;
        });
        if (organizationId) joined.push(organizationId);
      } catch (error) {
        logger.warn("invitation could not be accepted at sign-in", {
          invitationId: id,
          error: error instanceof Error ? error.message : "unknown",
        });
      }
    }
    return { organizationIds: joined };
  },
  { tenantScoped: false },
);

/** For the sign-in paths: how many restaurants the person just joined. A failure is logged and never blocks the sign-in. */
export async function claimAtSignIn(user: { id: string; email: string }): Promise<number> {
  try {
    return (await claimPendingInvitations(user)).organizationIds.length;
  } catch (error) {
    logger.warn("pending invitations could not be checked at sign-in", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return 0;
  }
}
