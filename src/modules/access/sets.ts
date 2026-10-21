import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import {
  isAdminOnlyAction,
  isPermissionId,
  limitsSchema,
  withRequirements,
  type PermissionId,
  type PermissionLimits,
} from "./catalog";
import { forTenant } from "./context";
import { canAdminOnly, type TenantContext } from "./evaluate";
import { invitations, permissionSetItems, permissionSets, staffAssignments } from "./schema";
import { PERMISSION_TEMPLATES } from "./templates";

/**
 * Permission sets, shown to people as access levels (Tech_1.4.2, UX_1.4). Only Admins manage
 * them (HLD_1.4.4). A set holds only catalog permissions, never admin-only actions, and a set
 * that people use cannot be deleted.
 */
export const setInputSchema = z.object({
  name: z.string().trim().min(2, "Give the access level a name.").max(60),
  description: z.string().trim().max(200).default(""),
  permissions: z.array(z.string().max(80)).max(100),
  limits: z.record(z.string(), z.unknown()).default({}),
});
export type SetInput = z.infer<typeof setInputSchema>;

export type PermissionSetView = {
  id: string;
  name: string;
  description: string;
  permissions: PermissionId[];
  limits: PermissionLimits;
  templateKey: string | null;
  memberCount: number;
  updatedAt: Date;
};

function requireSetAdmin(ctx: TenantContext): void {
  if (!canAdminOnly(ctx, "permission_sets.manage")) {
    throw AppError.forbidden(
      "You do not have access to Access levels. Ask an Admin to update your access level.",
    );
  }
}

/** Validates what an Admin submitted: known permissions only, no admin-only actions, valid limits. */
export function normaliseSetInput(input: SetInput): {
  permissions: PermissionId[];
  limits: PermissionLimits;
} {
  const unknown: string[] = [];
  const chosen: PermissionId[] = [];
  for (const p of input.permissions) {
    if (isAdminOnlyAction(p)) {
      throw AppError.validation("Admin-only actions cannot be added to an access level.", {
        permissions: [p],
      });
    }
    if (isPermissionId(p)) chosen.push(p);
    else unknown.push(p);
  }
  if (unknown.length > 0)
    throw AppError.validation("Some permissions are not known.", { permissions: unknown });
  const permissions = withRequirements(chosen);
  const limits = limitsSchema.safeParse(input.limits);
  if (!limits.success) {
    throw AppError.validation("Check the limits you entered.", {
      limits: limits.error.issues.map((i) => i.message),
    });
  }
  const max = limits.data["discounts.apply"]?.maxPercent;
  if (max !== undefined && !permissions.includes("discounts.apply")) {
    throw AppError.validation("Turn on giving discounts before setting a limit.", {
      limits: ["discounts.apply"],
    });
  }
  return { permissions, limits: limits.data };
}

async function loadSet(tx: Tx, id: string): Promise<PermissionSetView> {
  const [row] = await tx.select().from(permissionSets).where(eq(permissionSets.id, id)).limit(1);
  if (!row) throw AppError.notFound("We could not find that access level.");
  const items = await tx
    .select()
    .from(permissionSetItems)
    .where(eq(permissionSetItems.permissionSetId, id));
  const [count] = await tx
    .select({ n: sql<number>`count(distinct user_id)::int` })
    .from(staffAssignments)
    .where(eq(staffAssignments.permissionSetId, id));
  const limits = limitsSchema.safeParse(row.limits);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: items.map((i) => i.permission).filter(isPermissionId),
    limits: limits.success ? limits.data : {},
    templateKey: row.templateKey,
    memberCount: count?.n ?? 0,
    updatedAt: row.updatedAt,
  };
}

export const listPermissionSets = defineService(
  "access.listPermissionSets",
  async (ctx: TenantContext): Promise<PermissionSetView[]> => {
    if (ctx.kind !== "admin" && !canAdminOnly(ctx, "permission_sets.manage")) {
      // People who invite staff need to see the names of levels, not the editor.
      if (!ctx.assignments.some((a) => a.permissions.has("staff.manage")))
        throw AppError.forbidden();
    }
    return forTenant(ctx, async (tx) => {
      const rows = await tx
        .select({ id: permissionSets.id })
        .from(permissionSets)
        .orderBy(asc(permissionSets.name));
      return Promise.all(rows.map((r) => loadSet(tx, r.id)));
    });
  },
);

export const getPermissionSet = defineService(
  "access.getPermissionSet",
  async (ctx: TenantContext, id: string): Promise<PermissionSetView> => {
    requireSetAdmin(ctx);
    return forTenant(ctx, (tx) => loadSet(tx, id));
  },
);

export async function insertSetRows(
  tx: Tx,
  orgId: string,
  input: {
    name: string;
    description: string;
    permissions: PermissionId[];
    limits: PermissionLimits;
    templateKey?: string | null;
  },
): Promise<string> {
  const [row] = await tx
    .insert(permissionSets)
    .values({
      organizationId: orgId,
      name: input.name,
      description: input.description,
      limits: input.limits as Record<string, unknown>,
      templateKey: input.templateKey ?? null,
    })
    .returning({ id: permissionSets.id });
  if (!row) throw new Error("Permission set insert returned no row");
  if (input.permissions.length > 0) {
    await tx
      .insert(permissionSetItems)
      .values(
        input.permissions.map((permission) => ({
          permissionSetId: row.id,
          permission,
          organizationId: orgId,
        })),
      );
  }
  return row.id;
}

function conflictOnName(error: unknown): never {
  if (
    (error as { code?: string; cause?: { code?: string } }).code === "23505" ||
    (error as { cause?: { code?: string } }).cause?.code === "23505"
  ) {
    throw AppError.conflict("You already have an access level with that name.");
  }
  throw error;
}

export const createPermissionSet = defineService(
  "access.createPermissionSet",
  async (
    ctx: TenantContext,
    raw: unknown,
    meta: { requestId?: string } = {},
  ): Promise<PermissionSetView> => {
    requireSetAdmin(ctx);
    const parsed = setInputSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("Check the highlighted fields.", flatten(parsed.error));
    const { permissions, limits } = normaliseSetInput(parsed.data);
    return forTenant(ctx, async (tx) => {
      let id: string;
      try {
        id = await insertSetRows(tx, ctx.orgId, {
          name: parsed.data.name,
          description: parsed.data.description,
          permissions,
          limits,
        });
      } catch (e) {
        conflictOnName(e);
      }
      const view = await loadSet(tx, id);
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "permission_set.created",
        entity: { type: "permission_set", id },
        after: { name: view.name, permissions: view.permissions, limits: view.limits },
        requestId: meta.requestId ?? ctx.requestId ?? null,
      });
      return view;
    });
  },
);

/** Copies a starter template into the organisation's own sets. Never a live link (Tech_1.4.4). */
export const createSetFromTemplate = defineService(
  "access.createSetFromTemplate",
  async (ctx: TenantContext, templateKey: string): Promise<PermissionSetView> => {
    requireSetAdmin(ctx);
    const template = PERMISSION_TEMPLATES.find(
      (t) => t.key === templateKey && t.module !== "inventory",
    );
    if (!template) throw AppError.notFound("We could not find that template.");
    return forTenant(ctx, async (tx) => {
      const existing = await tx.select({ name: permissionSets.name }).from(permissionSets);
      const taken = new Set(existing.map((e) => e.name.toLowerCase()));
      let name = template.name;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${template.name} ${n}`;
      const id = await insertSetRows(tx, ctx.orgId, {
        name,
        description: template.description,
        permissions: template.permissions,
        limits: template.limits,
        templateKey: template.key,
      });
      const view = await loadSet(tx, id);
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "permission_set.created",
        entity: { type: "permission_set", id },
        after: { name: view.name, template: template.key },
        requestId: ctx.requestId ?? null,
      });
      return view;
    });
  },
);

export const updatePermissionSet = defineService(
  "access.updatePermissionSet",
  async (ctx: TenantContext, id: string, raw: unknown): Promise<PermissionSetView> => {
    requireSetAdmin(ctx);
    const parsed = setInputSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("Check the highlighted fields.", flatten(parsed.error));
    const { permissions, limits } = normaliseSetInput(parsed.data);
    return forTenant(ctx, async (tx) => {
      const before = await loadSet(tx, id);
      try {
        await tx
          .update(permissionSets)
          .set({
            name: parsed.data.name,
            description: parsed.data.description,
            limits: limits as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(permissionSets.id, id));
      } catch (e) {
        conflictOnName(e);
      }
      await tx.delete(permissionSetItems).where(eq(permissionSetItems.permissionSetId, id));
      if (permissions.length > 0) {
        await tx
          .insert(permissionSetItems)
          .values(
            permissions.map((permission) => ({
              permissionSetId: id,
              permission,
              organizationId: ctx.orgId,
            })),
          );
      }
      const after = await loadSet(tx, id);
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "permission_set.updated",
        entity: { type: "permission_set", id },
        before: { name: before.name, permissions: before.permissions, limits: before.limits },
        after: { name: after.name, permissions: after.permissions, limits: after.limits },
        requestId: ctx.requestId ?? null,
      });
      return after;
    });
  },
);

export const deletePermissionSet = defineService(
  "access.deletePermissionSet",
  async (ctx: TenantContext, id: string): Promise<void> => {
    requireSetAdmin(ctx);
    await forTenant(ctx, async (tx) => {
      const before = await loadSet(tx, id);
      const [pending] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(invitations)
        .where(
          and(
            eq(invitations.permissionSetId, id),
            sql`${invitations.usedAt} is null and ${invitations.revokedAt} is null and ${invitations.expiresAt} > now()`,
          ),
        );
      const inUse = before.memberCount + (pending?.n ?? 0);
      if (inUse > 0) {
        throw AppError.conflict(
          `${inUse} ${inUse === 1 ? "person uses" : "people use"} this access level. Move them to another level first.`,
          { inUse },
        );
      }
      await tx.delete(permissionSets).where(eq(permissionSets.id, id));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "permission_set.deleted",
        entity: { type: "permission_set", id },
        before: { name: before.name, permissions: before.permissions },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/** Sets the organisation starts with: every template that is available now. Used when it is created. */
export async function seedDefaultSets(
  tx: Tx,
  orgId: string,
  options: { inventoryEnabled?: boolean } = {},
): Promise<Record<string, string>> {
  const created: Record<string, string> = {};
  for (const t of PERMISSION_TEMPLATES) {
    if (t.module === "inventory" && !options.inventoryEnabled) continue;
    created[t.key] = await insertSetRows(tx, orgId, {
      name: t.name,
      description: t.description,
      permissions: t.permissions,
      limits: t.limits,
      templateKey: t.key,
    });
  }
  return created;
}

export function flatten(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) (out[issue.path.join(".") || "_"] ??= []).push(issue.message);
  return out;
}
