import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Logo } from "@/components/shared/logo";
import { BottomNav, SidebarNav } from "@/components/staff/nav-links";
import { OutletSwitcher } from "@/components/staff/outlet-switcher";
import { ViewSwitch } from "@/components/staff/view-switch";
import { SubscriptionBanner } from "@/components/staff/subscription-banner";
import { UserMenu } from "@/components/staff/user-menu";
import {
  navigationFor,
  navigationForMode,
  reachableBranchIds,
  resolveStaffRequest,
  seesSeveralOutlets,
  viewModeFor,
} from "@/modules/access";
import { currentAnnouncement } from "@/modules/platform";
import { getSubscriptionBanner, listEnabledAddons } from "@/modules/subscriptions";
import { listBranchesInScope, readOrganization } from "@/modules/tenancy";
import { signOutNow } from "../../../(auth)/actions";
import { VIEW_COOKIE } from "../view-mode";

/**
 * The staff shell (UX_1.2.1): a sidebar on tablets and laptops, a top bar and bottom navigation on
 * phones. Navigation follows permissions: nobody sees an item that would only say they cannot use it.
 */
export default async function ShellLayout({ children }: { children: React.ReactNode }) {
  const req = await resolveStaffRequest();
  if (!req) redirect("/sign-in");
  if (!req.ctx) redirect("/app");
  const { ctx, session } = req;
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const [org, outlets, announcement, billingBanner, addons] = await Promise.all([
    readOrganization(scope),
    listBranchesInScope(scope),
    currentAnnouncement(ctx),
    // Only Admins can act on billing, so only they pay for the lookup (PRD section 7).
    ctx.kind === "admin" ? getSubscriptionBanner(ctx).catch(() => null) : Promise.resolve(null),
    // Stock, Purchases and Guests show only for add-ons the restaurant has paid for or is trying.
    listEnabledAddons(ctx).catch(() => [] as string[]),
  ]);
  const multiOutlet = org?.outletMode === "multi" && outlets.length > 1;
  const canSeeAll = seesSeveralOutlets(ctx, multiOutlet);
  // The Counter screen is for restaurants where guests collect at a counter. A table-only restaurant never sees it.
  // The all-outlets screen is for people who look over more than one outlet.
  const jar = await cookies();
  // Business view: the stakeholder overview, reports and setup. Outlet view: the floor of one outlet. Admins start in the
  // business view; everyone else keeps the screens they had until they switch it on (Settings, or the switch below).
  const mode = viewModeFor(ctx, multiOutlet, jar.get(VIEW_COOKIE)?.value);
  const nav = navigationForMode(
    navigationFor(ctx, undefined, new Set(addons))
      .filter(
        (item) =>
          item.key !== "counter" || org?.serviceStyle === "counter" || org?.serviceStyle === "both",
      )
      .filter((item) => item.key !== "business" || canSeeAll),
    mode,
  );
  const wanted = jar.get("kaleva-outlet")?.value;
  const activeOutlet = outlets.find((o) => o.id === wanted) ?? outlets[0];
  const showOutlets = org?.outletMode === "multi" && outlets.length > 1 && mode === "outlet";
  const orgName = org?.name ?? "Your restaurant";

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[16rem_1fr]">
      <aside className="hidden print:hidden border-r border-border bg-surface md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:gap-4 md:overflow-y-auto md:p-3">
        <Link href="/app" className="rounded-(--button-radius) px-3 pt-2">
          <Logo />
        </Link>
        <div className="flex flex-col gap-2 px-3">
          <p className="truncate text-sm font-medium" title={orgName}>
            {orgName}
          </p>
          {canSeeAll ? <ViewSwitch mode={mode} /> : null}
          {showOutlets && activeOutlet ? (
            <OutletSwitcher outlets={outlets} activeId={activeOutlet.id} showAll={canSeeAll} />
          ) : null}
        </div>
        <div className="flex-1">
          <SidebarNav items={nav} />
        </div>
        <UserMenu
          name={req.acting?.name ?? session.user.name}
          email={req.acting ? `Shared device, ${session.user.name}` : session.user.email}
          canSwitch={req.organizationCount > 1}
          signOut={signOutNow}
        />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="print:hidden sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2 pt-safe md:hidden">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-base font-semibold">{orgName}</span>
            {showOutlets && activeOutlet ? (
              <span className="truncate text-sm text-text-muted">{activeOutlet.name}</span>
            ) : mode === "business" ? (
              <span className="truncate text-sm text-text-muted">All outlets</span>
            ) : null}
          </div>
          {canSeeAll ? (
            <div className="order-last w-full">
              <ViewSwitch mode={mode} compact />
            </div>
          ) : null}
          <div className="w-44 shrink-0">
            <UserMenu
              name={req.acting?.name ?? session.user.name}
              email={req.acting ? `Shared device, ${session.user.name}` : session.user.email}
              canSwitch={req.organizationCount > 1}
              signOut={signOutNow}
            />
          </div>
        </header>
        <main
          id="content"
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 md:px-8 md:pb-10"
        >
          {announcement ? (
            <Alert tone={announcement.tone} className="mb-4 print:hidden">
              {announcement.message}
            </Alert>
          ) : null}
          <SubscriptionBanner view={billingBanner} />
          {children}
        </main>
      </div>
      <div className="print:hidden">
        <BottomNav items={nav} />
      </div>
    </div>
  );
}
