import { z } from "zod";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { uuidv7 } from "@/lib/id";
import { seedDefaultSets } from "@/modules/access";
import { audit } from "@/modules/audit";
import { createBranchRow, createMembership, createOrganizationRow } from "@/modules/tenancy";

/**
 * Creating a restaurant (Tech_2.1.4): one transaction makes the organisation, its first outlet,
 * the creator as the Owner (an Admin), and the starter access levels copied from the templates.
 * Row-level security allows the inserts because the transaction is scoped to the new id first.
 * The wizard around it (Phase 2) adds the profile and the guided steps.
 */
export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Enter the restaurant name.").max(80),
  outletName: z.string().trim().min(2).max(80).optional(),
  timezone: z.string().max(60).optional(),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const createOrganization = defineService(
  "onboarding.createOrganization",
  async (userId: string, raw: unknown): Promise<{ organizationId: string; branchId: string }> => {
    const parsed = createOrganizationSchema.safeParse(raw);
    if (!parsed.success) {
      throw AppError.validation("Check the highlighted fields.", {
        name: parsed.error.issues.map((i) => i.message),
      });
    }
    const orgId = uuidv7();
    return withScope({ orgId, userId, branchIds: "*" }, async (tx) => {
      await createOrganizationRow(tx, { id: orgId, name: parsed.data.name });
      const branch = await createBranchRow(tx, {
        organizationId: orgId,
        name: parsed.data.outletName ?? parsed.data.name,
        ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
      });
      await createMembership(tx, { userId, organizationId: orgId, kind: "admin", isOwner: true });
      await seedDefaultSets(tx, orgId);
      await audit(tx, {
        organizationId: orgId,
        actor: { type: "staff", id: userId },
        action: "organization.created",
        entity: { type: "organization", id: orgId },
        after: { name: parsed.data.name },
      });
      return { organizationId: orgId, branchId: branch.id };
    });
  },
  // Creates a new tenant rather than acting inside one, so there is no other tenant to cross into.
  { tenantScoped: false },
);
