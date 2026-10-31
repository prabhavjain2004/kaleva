import { NoAccess, PageHeader } from "@/components/shared/page";
import { SectionNav, type SectionLink } from "@/components/staff/section-nav";
import { requireTenantContext } from "@/modules/access";
import { getOnboarding } from "@/modules/onboarding";
import { listStations, stationScreensVisible } from "@/modules/stations";
import { resolveActiveOutlet } from "../../active-outlet";

/**
 * Settings (UX_2.2.1): sections in a left list on laptops and a scrolling row on phones. The kitchen counters section
 * appears only when the owner said the outlet has several counters (UX_2.5.1). Printers and Integrations are switched off
 * (braindump A97). Plan and subscription is back, for Admins (A150).
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin" && !ctx.assignments.some((a) => a.permissions.has("settings.view"))) return <NoAccess area="Settings" />;
  const { active, outlets } = await resolveActiveOutlet(ctx);
  const counters = active ? await listStations(ctx, active.id) : [];
  const several = stationScreensVisible(counters) || (ctx.kind === "admin" && (await getOnboarding(ctx)).profile.prepStyle === "several_counters");
  const items: SectionLink[] = [
    { href: "/app/settings", label: "Restaurant" },
    { href: "/app/settings/outlets", label: outlets.length > 1 ? "Outlets" : "Outlet" },
    { href: "/app/settings/ordering", label: "Ordering" },
    { href: "/app/settings/billing", label: "Billing and tax" },
    { href: "/app/settings/public-page", label: "Public page" },
    { href: "/app/settings/languages", label: "Languages" },
    ...(several ? [{ href: "/app/settings/counters", label: "Kitchen counters" }] : []),
    { href: "/app/team", label: "Team" },
    ...(ctx.kind === "admin"
      ? [
          { href: "/app/settings/pins", label: "Shared-device PINs" },
          { href: "/app/settings/subscription", label: "Plan and subscription" },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" description="Everything about your restaurant, in one place." />
      <div className="flex flex-col gap-6 md:flex-row">
        <SectionNav items={items} label="Settings sections" />
        <div className="flex min-w-0 flex-1 flex-col gap-6">{children}</div>
      </div>
    </div>
  );
}
