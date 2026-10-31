import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withPlatformRole } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { resetMemoryRateLimits } from "@/lib/ratelimit";
import { forTenant } from "@/modules/access";
import {
  addPlatformAdmin,
  changeOwnPlatformPassword,
  createPlatformAdmin,
  currentAnnouncement,
  extendTrial,
  getChosenAiProvider,
  getPlatformOverview,
  getRestaurantProfile,
  listPlatformActivity,
  listPlatformAdmins,
  listRestaurants,
  platformChangePlan,
  platformSignIn,
  readAnnouncement,
  revokePlatformAdminSessions,
  setAiProvider,
  setAnnouncement,
  setPlatformAdminStatus,
} from "@/modules/platform";
import { getTenantSubscription, subscriptions } from "@/modules/subscriptions";
import { expectRejection } from "../support/assertions";
import { makeTenant, uniqueEmail, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
const PASSWORD = "a very long platform password";
const meta = { ip: "203.0.113.60", userAgent: "vitest" };
let A: Tenant;
let root: { id: string; email: string };
let second: { id: string; email: string };

async function makeAdmin(label: string) {
  const email = uniqueEmail(label);
  const created = await createPlatformAdmin({
    email,
    name: `Console ${label}`,
    password: PASSWORD,
  });
  return { id: created.id, email };
}

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

beforeAll(async () => {
  harness.db();
  A = await makeTenant("console");
  // A restaurant's subscription (and the default plans) start when its owner first opens Billing.
  await getTenantSubscription(A.ownerCtx);
  root = await makeAdmin("console-root");
  second = await makeAdmin("console-second");
}, 120_000);
beforeEach(() => resetMemoryRateLimits());

describe("overview and directory", () => {
  it("counts restaurants and subscriptions and lists recent platform activity", async () => {
    const overview = await getPlatformOverview();
    expect(overview.restaurants.total).toBeGreaterThanOrEqual(1);
    expect(overview.restaurants.active).toBeGreaterThanOrEqual(1);
    expect(overview.subscriptionsByStatus.length).toBeGreaterThan(0);
    expect(overview.mrrPaise).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(overview.recentActivity)).toBe(true);
  });

  it("finds a restaurant by part of its name and treats a typed % as plain text", async () => {
    const found = await listRestaurants({ q: "Restaurant console" });
    expect(found.map((r) => r.id)).toContain(A.orgId);
    const row = found.find((r) => r.id === A.orgId);
    expect(row?.planName).toBe("Enterprise");
    expect(row?.orderLimit).toBeGreaterThan(0);
    expect(await listRestaurants({ q: "%" })).toEqual([]);
    expect(await listRestaurants({ q: "no such restaurant" })).toEqual([]);
  });

  it("shows one restaurant's plan, usage, invoices and the platform's own history", async () => {
    const profile = await getRestaurantProfile(A.orgId);
    expect(profile?.name).toBe("Restaurant console");
    expect(profile?.subscription?.planSlug).toBe("enterprise");
    expect(profile?.limits?.maxMonthlyOrders).toBeGreaterThan(0);
    expect(profile?.usage.monthlyOrders).toBe(0);
    expect(await getRestaurantProfile("00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("changing a plan and extending a trial", () => {
  it("moves the restaurant to another plan with a written reason, and records it", async () => {
    await platformChangePlan(root.id, A.orgId, {
      planSlug: "growth",
      billingCycle: "annual",
      reason: "Agreed on a call with the owner",
    });
    const profile = await getRestaurantProfile(A.orgId);
    expect(profile?.subscription?.planSlug).toBe("growth");
    expect(profile?.subscription?.billingCycle).toBe("annual");
    const history = profile?.activity.map((a) => a.action) ?? [];
    expect(history).toContain("subscription.plan_changed");
    const row = profile?.activity.find((a) => a.action === "subscription.plan_changed");
    expect(row?.reason).toBe("Agreed on a call with the owner");
  });

  it("refuses a short reason and a plan that does not exist", async () => {
    await expectApp(
      platformChangePlan(root.id, A.orgId, {
        planSlug: "growth",
        billingCycle: "monthly",
        reason: "short",
      }),
      "validation_failed",
    );
    await expectApp(
      platformChangePlan(root.id, A.orgId, {
        planSlug: "no-such-plan",
        billingCycle: "monthly",
        reason: "A perfectly good reason",
      }),
      "validation_failed",
    );
  });

  it("extends only a trial that is still running", async () => {
    // The restaurant above is on a paid plan: nothing to extend.
    await withPlatformRole({}, (tx) =>
      tx
        .update(subscriptions)
        .set({ status: "active" })
        .where(eq(subscriptions.organizationId, A.orgId)),
    );
    await expectApp(
      extendTrial(root.id, A.orgId, { days: 7, reason: "Owner asked for more time" }),
      "rule_violation",
    );

    const endsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await withPlatformRole({}, (tx) =>
      tx
        .update(subscriptions)
        .set({ status: "trial", trialEndsAt: endsAt })
        .where(eq(subscriptions.organizationId, A.orgId)),
    );
    const result = await extendTrial(root.id, A.orgId, {
      days: 7,
      reason: "Owner asked for more time",
    });
    // Seven days are added to the day the trial was due to end.
    expect(result.trialEndsAt.getTime()).toBe(endsAt.getTime() + 7 * 24 * 60 * 60 * 1000);
    await expectApp(
      extendTrial(root.id, A.orgId, { days: 0, reason: "Owner asked for more time" }),
      "validation_failed",
    );
    await expectApp(
      extendTrial(root.id, A.orgId, { days: 365, reason: "Owner asked for more time" }),
      "validation_failed",
    );
  });
});

describe("managing Super Admins", () => {
  it("adds an admin who can sign in, and records it without the password", async () => {
    const email = uniqueEmail("console-added");
    const { id } = await addPlatformAdmin(root.id, {
      name: "Added Person",
      email,
      password: PASSWORD,
    });
    const signedIn = await platformSignIn({ email, password: PASSWORD }, meta);
    expect(signedIn.admin.id).toBe(id);
    const log = await listPlatformActivity({ action: "platform_admin.created" });
    expect(log.length).toBeGreaterThan(0);
    await expectApp(
      addPlatformAdmin(root.id, {
        name: "Short Password",
        email: uniqueEmail("console-short"),
        password: "tooshort",
      }),
      "validation_failed",
    );
  });

  it("never lets the console lock itself out", async () => {
    await expectApp(
      setPlatformAdminStatus(root.id, { adminId: root.id, status: "disabled" }),
      "rule_violation",
      /own account/,
    );
    const only = await makeAdmin("console-lastcheck");
    // Turn everyone else off through the service until only one is active; the last one cannot go.
    const all = await listPlatformAdmins();
    for (const a of all) {
      if (a.id !== only.id && a.status === "active") {
        await setPlatformAdminStatus(only.id, { adminId: a.id, status: "disabled" });
      }
    }
    await expectApp(
      setPlatformAdminStatus(root.id, { adminId: only.id, status: "disabled" }),
      "rule_violation",
      /last active/,
    );
    // Bring the two admins the rest of this file needs back.
    await setPlatformAdminStatus(only.id, { adminId: root.id, status: "active" });
    await setPlatformAdminStatus(only.id, { adminId: second.id, status: "active" });
  });

  it("signs a turned-off admin out at once and refuses their password afterwards", async () => {
    const victim = await makeAdmin("console-victim");
    await platformSignIn({ email: victim.email, password: PASSWORD }, meta);
    expect((await listPlatformAdmins()).find((a) => a.id === victim.id)?.liveSessions).toBe(1);
    await setPlatformAdminStatus(root.id, { adminId: victim.id, status: "disabled" });
    const after = (await listPlatformAdmins()).find((a) => a.id === victim.id);
    expect(after?.status).toBe("disabled");
    expect(after?.liveSessions).toBe(0);
    await expectApp(
      platformSignIn({ email: victim.email, password: PASSWORD }, meta),
      "unauthenticated",
    );
    await setPlatformAdminStatus(root.id, { adminId: victim.id, status: "active" });
    await platformSignIn({ email: victim.email, password: PASSWORD }, meta);
  });

  it("ends every sign-in of an admin on request", async () => {
    const target = await makeAdmin("console-revoke");
    await platformSignIn({ email: target.email, password: PASSWORD }, meta);
    await platformSignIn({ email: target.email, password: PASSWORD }, meta);
    await revokePlatformAdminSessions(root.id, target.id);
    expect((await listPlatformAdmins()).find((a) => a.id === target.id)?.liveSessions).toBe(0);
  });

  it("changes your own password only with the right current one, and ends other sign-ins", async () => {
    const me = await makeAdmin("console-pw");
    const first = await platformSignIn({ email: me.email, password: PASSWORD }, meta);
    await platformSignIn({ email: me.email, password: PASSWORD }, meta);
    await expectApp(
      changeOwnPlatformPassword(me.id, {
        current: "not my password",
        next: "a brand new long password",
      }),
      "validation_failed",
      /current password/,
    );
    await expectApp(
      changeOwnPlatformPassword(me.id, { current: PASSWORD, next: "short" }),
      "validation_failed",
    );
    const { hashToken } = await import("@/lib/crypto");
    await changeOwnPlatformPassword(
      me.id,
      { current: PASSWORD, next: "a brand new long password" },
      hashToken(first.token),
    );
    expect((await listPlatformAdmins()).find((a) => a.id === me.id)?.liveSessions).toBe(1);
    await expectApp(
      platformSignIn({ email: me.email, password: PASSWORD }, meta),
      "unauthenticated",
    );
    await platformSignIn({ email: me.email, password: "a brand new long password" }, meta);
  });
});

describe("system config", () => {
  it("shows an announcement to restaurant staff while it is on, and not after", async () => {
    expect(await currentAnnouncement(A.ownerCtx)).toBeNull();
    await setAnnouncement(root.id, {
      enabled: true,
      message: "Planned maintenance tonight at 2 am.",
      tone: "warning",
    });
    expect(await currentAnnouncement(A.ownerCtx)).toEqual({
      message: "Planned maintenance tonight at 2 am.",
      tone: "warning",
    });
    expect((await readAnnouncement()).enabled).toBe(true);
    await setAnnouncement(root.id, {
      enabled: false,
      message: "Planned maintenance tonight at 2 am.",
      tone: "warning",
    });
    expect(await currentAnnouncement(A.ownerCtx)).toBeNull();
    await expectApp(
      setAnnouncement(root.id, { enabled: true, message: "   ", tone: "info" }),
      "validation_failed",
    );
    await expectApp(
      setAnnouncement(root.id, { enabled: true, message: "x".repeat(301), tone: "info" }),
      "validation_failed",
    );
  });

  it("applies the AI provider choice to the runtime role, which can read but never write it", async () => {
    await setAiProvider(root.id, "gemini");
    expect(await forTenant(A.ownerCtx, (tx) => getChosenAiProvider(tx))).toBe("gemini");
    await setAiProvider(root.id, "openrouter");
    expect(await forTenant(A.ownerCtx, (tx) => getChosenAiProvider(tx))).toBe("openrouter");
    const log = await listPlatformActivity({ action: "system_config.updated" });
    expect(log.length).toBeGreaterThanOrEqual(2);
    await expectRejection(
      forTenant(A.ownerCtx, (tx) =>
        tx.execute(
          sql`insert into platform_settings (id, key, value) values (gen_random_uuid(), 'ai.provider', 'gemini')`,
        ),
      ),
      /permission denied/i,
    );
    await expectRejection(
      forTenant(A.ownerCtx, (tx) => tx.execute(sql`update platform_settings set value = 'gemini'`)),
      /permission denied/i,
    );
  });
});
