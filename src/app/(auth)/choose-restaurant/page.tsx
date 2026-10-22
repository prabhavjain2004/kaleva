import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RestaurantChoice } from "@/components/staff/restaurant-forms";
import { resolveStaffRequest } from "@/modules/access";
import { listMyOrganizations } from "@/modules/tenancy";
import { switchRestaurantAction } from "../../(staff)/app/actions";

export const metadata: Metadata = { title: "Choose a restaurant", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Shown when a person belongs to several restaurants (UX_1.1.1). Choosing revalidates the membership. */
export default async function ChooseRestaurantPage() {
  const req = await resolveStaffRequest();
  if (!req) redirect("/sign-in");
  const mine = await listMyOrganizations(req.session.user.id);
  if (mine.length === 0) redirect("/app/new");
  return (
    <>
      <h1 className="text-3xl font-semibold">Choose a restaurant</h1>
      <ul className="flex flex-col gap-3">
        {mine.map((m) => (
          <li key={m.organizationId}>
            <RestaurantChoice action={switchRestaurantAction} organizationId={m.organizationId} name={m.name} role={m.isOwner ? "Owner" : m.kind === "admin" ? "Admin" : "Team member"} />
          </li>
        ))}
      </ul>
      <p className="text-center text-sm">
        <Link href="/app/new" className="text-primary underline underline-offset-4">
          Create another restaurant
        </Link>
      </p>
    </>
  );
}
