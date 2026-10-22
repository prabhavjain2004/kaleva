import { redirect } from "next/navigation";
import { homeRouteFor, resolveStaffRequest } from "@/modules/access";

export const dynamic = "force-dynamic";

/** Where a person lands after signing in: their organisation's first screen, or a choice to make first. */
export default async function AppEntry() {
  const req = await resolveStaffRequest();
  if (!req) redirect("/sign-in");
  if (!req.ctx) redirect(req.organizationCount === 0 ? "/app/new" : "/choose-restaurant");
  redirect(homeRouteFor(req.ctx));
}
