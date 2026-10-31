"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import {
  assignPermissionSet,
  createPermissionSet,
  createSetFromTemplate,
  deactivateMember,
  deletePermissionSet,
  inviteTeamMember,
  reactivateMember,
  removeAssignment,
  resolveLanding,
  revokeInvitation,
  sessionFormAction,
  setMemberKind,
  staffFormAction,
  updateAssignment,
  updatePermissionSet,
  homeRouteFor,
  viewModeFor,
} from "@/modules/access";
import { createOrganization } from "@/modules/onboarding";
import { setActiveOrganization } from "@/modules/tenancy";
import { VIEW_COOKIE, resolveViewMode } from "./view-mode";

const OUTLET_COOKIE = "kaleva-outlet";

const text = (fd: FormData, key: string) => (typeof fd.get(key) === "string" ? (fd.get(key) as string) : "");

function parseJson<T>(fd: FormData, key: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(text(fd, key));
  } catch {
    throw AppError.validation("The form could not be read. Reload the page and try again.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the highlighted fields and try again.");
  return parsed.data;
}

/* ---------- Restaurants ---------- */

export const switchRestaurantAction = sessionFormAction("staff.switchRestaurant", async (session, fd) => {
  await setActiveOrganization(session.sessionId, session.user.id, text(fd, "organizationId"));
  redirect(await resolveLanding(session));
});

export const createRestaurantAction = sessionFormAction("staff.createRestaurant", async (session, fd) => {
  const { organizationId } = await createOrganization(session.user.id, { name: text(fd, "name") });
  await setActiveOrganization(session.sessionId, session.user.id, organizationId);
  // A new restaurant starts in the setup wizard (PRD_2.1).
  redirect("/app/setup");
});

/** The active outlet is a convenience stored in a cookie. It carries no authority and is checked on every use. */
const COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/app", maxAge: 60 * 60 * 24 * 90 } as const;
/** The value the outlet switcher sends for "All outlets". */
const ALL_OUTLETS = "__all__";

/**
 * Moves the person into the business view or the outlet view and lands them on that mode's first screen. The cookie is a
 * convenience: `viewModeFor` only honours "business" for someone who holds the stakeholder overview.
 */
async function enterView(ctx: Parameters<typeof viewModeFor>[0], wanted: string): Promise<never> {
  const { multiOutlet } = await resolveViewMode(ctx);
  const mode = viewModeFor(ctx, multiOutlet, wanted);
  (await cookies()).set(VIEW_COOKIE, mode, COOKIE_OPTIONS);
  revalidatePath("/app", "layout");
  redirect(homeRouteFor(ctx, undefined, { multiOutlet, view: mode }));
}

export const switchOutletAction = staffFormAction("staff.switchOutlet", async (ctx, fd) => {
  const wanted = text(fd, "branchId");
  if (wanted === ALL_OUTLETS) return enterView(ctx, "business");
  (await cookies()).set(OUTLET_COOKIE, wanted, COOKIE_OPTIONS);
  // "Open outlet" on the business view: pick the outlet and go to its floor in one step.
  if (text(fd, "open") === "1") return enterView(ctx, "outlet");
  revalidatePath("/app", "layout");
});

export const setViewAction = staffFormAction("staff.setView", async (ctx, fd) => enterView(ctx, text(fd, "view")));

/* ---------- Access levels ---------- */

const accessLevelPayload = z.object({
  id: z.uuid().optional(),
  name: z.string(),
  description: z.string().default(""),
  permissions: z.array(z.string()),
  limits: z.record(z.string(), z.unknown()).default({}),
});

export const saveAccessLevelAction = staffFormAction(
  "staff.saveAccessLevel",
  async (ctx, fd) => {
    const p = parseJson(fd, "payload", accessLevelPayload);
    const input = { name: p.name, description: p.description, permissions: p.permissions, limits: p.limits };
    if (p.id) await updatePermissionSet(ctx, p.id, input);
    else await createPermissionSet(ctx, input);
    revalidatePath("/app/access");
    redirect("/app/access");
  },
  { sensitive: true },
);

export const deleteAccessLevelAction = staffFormAction(
  "staff.deleteAccessLevel",
  async (ctx, fd) => {
    await deletePermissionSet(ctx, text(fd, "id"));
    revalidatePath("/app/access");
    redirect("/app/access");
  },
  { sensitive: true },
);

export const createFromTemplateAction = staffFormAction(
  "staff.createAccessLevelFromTemplate",
  async (ctx, fd) => {
    const set = await createSetFromTemplate(ctx, text(fd, "templateKey"));
    revalidatePath("/app/access");
    redirect(`/app/access/${set.id}`);
  },
  { sensitive: true },
);

/* ---------- Team ---------- */

const scopeFields = z.object({
  permissionSetId: z.string().optional(),
  allBranches: z.boolean().default(false),
  branchIds: z.array(z.string()).default([]),
});

function scopeFromForm(fd: FormData) {
  const all = text(fd, "branchScope") === "all";
  return scopeFields.parse({
    permissionSetId: text(fd, "permissionSetId") || undefined,
    allBranches: all,
    branchIds: fd.getAll("branchIds").filter((v): v is string => typeof v === "string"),
  });
}

export const inviteAction = staffFormAction(
  "staff.invite",
  async (ctx, fd) => {
    const scope = scopeFromForm(fd);
    const email = text(fd, "email");
    await inviteTeamMember(ctx, {
      email,
      kind: text(fd, "kind") === "admin" ? "admin" : "staff",
      permissionSetId: scope.permissionSetId,
      allBranches: scope.allBranches,
      branchIds: scope.branchIds,
      stationIds: fd.getAll("stationIds").filter((v): v is string => typeof v === "string"),
    });
    revalidatePath("/app/team");
    return { status: "ok", message: `Invitation sent to ${email.trim().toLowerCase()}. It expires in 3 days.` };
  },
  { sensitive: true },
);

export const revokeInvitationAction = staffFormAction("staff.revokeInvitation", async (ctx, fd) => {
  await revokeInvitation(ctx, text(fd, "invitationId"));
  revalidatePath("/app/team");
  return { status: "ok", message: "Invitation cancelled." };
});

export const changeAccessAction = staffFormAction(
  "staff.changeAccess",
  async (ctx, fd) => {
    const scope = scopeFromForm(fd);
    const input = { permissionSetId: scope.permissionSetId ?? "", allBranches: scope.allBranches, branchIds: scope.branchIds, stationIds: [] as string[] };
    const assignmentId = text(fd, "assignmentId");
    if (assignmentId) await updateAssignment(ctx, assignmentId, input);
    else await assignPermissionSet(ctx, text(fd, "userId"), input);
    revalidatePath("/app/team");
    return { status: "ok", message: "Access updated." };
  },
  { sensitive: true },
);

export const removeAccessAction = staffFormAction(
  "staff.removeAccess",
  async (ctx, fd) => {
    await removeAssignment(ctx, text(fd, "assignmentId"));
    revalidatePath("/app/team");
    return { status: "ok", message: "Access removed." };
  },
  { sensitive: true },
);

export const deactivateMemberAction = staffFormAction(
  "staff.deactivateMember",
  async (ctx, fd) => {
    await deactivateMember(ctx, text(fd, "userId"), text(fd, "reason") || undefined);
    revalidatePath("/app/team");
    return { status: "ok", message: "Team member deactivated." };
  },
  { sensitive: true },
);

export const reactivateMemberAction = staffFormAction(
  "staff.reactivateMember",
  async (ctx, fd) => {
    await reactivateMember(ctx, text(fd, "userId"));
    revalidatePath("/app/team");
    return { status: "ok", message: "Team member reactivated." };
  },
  { sensitive: true },
);

export const setMemberKindAction = staffFormAction(
  "staff.setMemberKind",
  async (ctx, fd) => {
    await setMemberKind(ctx, text(fd, "userId"), text(fd, "kind") === "admin" ? "admin" : "staff");
    revalidatePath("/app/team");
    return { status: "ok", message: "Done." };
  },
  { sensitive: true },
);

