import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { claimAtSignIn, homeRouteFor, resolveStaffRequest } from "@/modules/access";
import { readOrganization } from "@/modules/tenancy";
import { VIEW_COOKIE } from "./view-mode";

export const dynamic = "force-dynamic";

/** Where a person lands after signing in: their organisation's first screen, or a choice to make first. */
export default async function AppEntry() {
  const req = await resolveStaffRequest();
  if (!req) redirect("/sign-in");
  // Coming back from Google lands here. Invitations waiting for this address are accepted first, then the page starts again.
  if ((await claimAtSignIn(req.session.user)) > 0) redirect("/app");
  if (!req.ctx) redirect(req.organizationCount === 0 ? "/app/new" : "/choose-restaurant");
  const org = await readOrganization({ orgId: req.ctx.orgId, userId: req.ctx.userId });
  const view = (await cookies()).get(VIEW_COOKIE)?.value ?? null;
  redirect(homeRouteFor(req.ctx, undefined, { multiOutlet: org?.outletMode === "multi", view }));
}
