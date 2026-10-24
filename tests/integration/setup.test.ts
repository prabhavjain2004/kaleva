import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { forTenant, loadTenantContext, type TenantContext } from "@/modules/access";
import { listAuditLogs } from "@/modules/audit";
import {
  completeStep,
  funnelCounts,
  getOnboarding,
  getSetupChecklist,
  recordStepViewed,
  registerChecklistProbe,
  saveProfile,
} from "@/modules/onboarding";
import {
  addOutlet,
  getOutletSettings,
  listOutlets,
  registerWaitingOrdersCounter,
  saveHours,
  saveOrderingSettings,
  saveOutletDetails,
  saveTaxMode,
  snapshotOrderSettings,
} from "@/modules/outlets";
import {
  checkHandleAvailability,
  getCurrentHandle,
  getPublicPageSettings,
  resolveHandle,
  savePublicPageSettings,
  setHandle,
  setOutletHandle,
} from "@/modules/publicpage";
import {
  createStation,
  deleteStation,
  listStations,
  renameStation,
  stationScreensVisible,
} from "@/modules/stations";
import {
  bulkCreateTableGroups,
  bulkCreateTables,
  countTablesWithLiveQr,
  createArea,
  createTable,
  deleteArea,
  getTableQr,
  listAreas,
  listQrCards,
  listTables,
  revokeQr,
  rotateQr,
  updateTable,
} from "@/modules/tables";
import {
  addTaxRate,
  getServiceCharge,
  getTaxDetails,
  listTaxRates,
  saveServiceCharge,
  saveTaxDetails,
} from "@/modules/taxes";
import { gstinCheckChar } from "@/modules/taxes";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { expectRejection } from "../support/assertions";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { onboardingEvents, qrCredentials, stations, tables } from "../support/tables";

const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;
let cashier: TenantContext;

beforeAll(async () => {
  harness.db();
  A = await makeTenant("setup-a");
  B = await makeTenant("setup-b");
  cashier = await A.cashierCtx();
}, 120_000);

async function expectField(promise: Promise<unknown>, field: string, message: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe("validation_failed");
    expect((e as AppError).fields?.[field]?.join(" ")).toMatch(message);
    return;
  }
  throw new Error("expected a validation error");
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

describe("a new restaurant starts with working defaults (Tech_2.1.4)", () => {
  it("creates outlet settings, a default counter, a service charge row and an empty public page", async () => {
    const settings = await getOutletSettings(A.ownerCtx, A.branchId);
    expect(settings.settings).toMatchObject({
      orderConfirmationRequired: true,
      pricesIncludeTax: false,
      orderingEnabled: true,
    });
    expect(settings.hours).toEqual([]);
    const counters = await listStations(A.ownerCtx, A.branchId);
    expect(counters).toHaveLength(1);
    expect(counters[0]).toMatchObject({ key: "kitchen", isDefault: true });
    expect(stationScreensVisible(counters)).toBe(false);
    expect(await getServiceCharge(A.ownerCtx, A.branchId)).toMatchObject({
      enabled: false,
      rateBp: 0,
    });
    expect((await getPublicPageSettings(A.ownerCtx)).published).toBe(false);
  });
});

describe("onboarding wizard state (Tech_2.1)", () => {
  it("starts at the first step and resumes where the person left off", async () => {
    const start = await getOnboarding(A.ownerCtx);
    expect(start.currentStep).toBe("about");
    expect(start.completed).toBe(false);
    expect(start.minutesLeft).toBeGreaterThan(0);
    await completeStep(A.ownerCtx, "about", "done");
    const resumed = await getOnboarding(A.ownerCtx);
    expect(resumed.statuses["about"]).toBe("done");
    expect(resumed.currentStep).toBe("outlet");
  });

  it("does not let a step that is needed to go live be skipped", async () => {
    await expectApp(
      completeStep(A.ownerCtx, "tables", "skipped"),
      "validation_failed",
      /needed before you can take orders/,
    );
    await expectApp(completeStep(A.ownerCtx, "menu", "skipped"), "validation_failed", /needed before you can take orders/);
  });

  it("does not finish the menu step until a dish is published", async () => {
    expect((await getOnboarding(A.ownerCtx)).steps.some((s) => s.id === "menu")).toBe(true);
    await expectApp(completeStep(A.ownerCtx, "menu", "done"), "validation_failed", /Publish at least one menu item/);
    expect((await getOnboarding(A.ownerCtx)).statuses["menu"]).toBeUndefined();
  });

  it("hides the team step for 'just me' and records answers, switching to multi-outlet for several outlets", async () => {
    const profile = await saveProfile(A.ownerCtx, { teamSize: "just_me", venueType: "cafe" });
    expect(profile.teamSize).toBe("just_me");
    expect((await getOnboarding(A.ownerCtx)).steps.some((s) => s.id === "team")).toBe(false);
    expect((await saveProfile(B.ownerCtx, { outletBand: "two_to_five" })).outletMode).toBe("multi");
    await expectApp(saveProfile(A.ownerCtx, { venueType: "spaceship" }), "validation_failed");
  });

  it("records funnel events once per step view and for completions", async () => {
    await recordStepViewed(A.ownerCtx, "outlet");
    await recordStepViewed(A.ownerCtx, "outlet");
    await completeStep(A.ownerCtx, "outlet", "skipped");
    const rows = await forTenant(A.ownerCtx, (tx) =>
      tx.select().from(onboardingEvents).where(eq(onboardingEvents.step, "outlet")),
    );
    expect(rows.filter((r) => r.event === "viewed")).toHaveLength(1);
    expect(rows.some((r) => r.event === "skipped")).toBe(true);
    const counts = await forTenant(A.ownerCtx, (tx) => funnelCounts(tx));
    expect(counts.find((c) => c.step === "outlet" && c.event === "viewed")?.restaurants).toBe(1);
  });

  it("is for Admins only", async () => {
    await expectApp(getOnboarding(cashier), "forbidden");
  });
});

describe("outlet settings (Tech_2.2)", () => {
  it("lets an Admin change the confirmation switch and records the old and new value", async () => {
    const r = await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: false,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    expect(r.changed).toBe(true);
    const page = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 20, action: "branch_settings.updated" }),
    );
    const row = page.items.find(
      (i) => (i.after as Record<string, unknown> | null)?.["orderConfirmationRequired"] === false,
    );
    expect(row?.before).toMatchObject({ orderConfirmationRequired: true });
    // Saving the same values again changes nothing and writes nothing.
    const again = await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: false,
      confirmationTimeoutMinutes: 5,
      orderingEnabled: true,
      staleSessionAlertHours: 4,
    });
    expect(again.changed).toBe(false);
  });

  it("reports how many orders are waiting when confirmation is turned off", async () => {
    registerWaitingOrdersCounter(async () => 3);
    try {
      await saveOrderingSettings(A.ownerCtx, A.branchId, {
        orderConfirmationRequired: true,
        confirmationTimeoutMinutes: 5,
        orderingEnabled: true,
        staleSessionAlertHours: 4,
      });
      const off = await saveOrderingSettings(A.ownerCtx, A.branchId, {
        orderConfirmationRequired: false,
        confirmationTimeoutMinutes: 5,
        orderingEnabled: true,
        staleSessionAlertHours: 4,
      });
      expect(off.waitingOrders).toBe(3);
    } finally {
      registerWaitingOrdersCounter(async () => 0);
    }
  });

  it("keeps the two money-affecting switches Admin-only, with a plain message", async () => {
    await expectApp(
      saveOrderingSettings(cashier, A.branchId, {
        orderConfirmationRequired: true,
        confirmationTimeoutMinutes: 5,
        orderingEnabled: true,
        staleSessionAlertHours: 4,
      }),
      "forbidden",
      /Only Admins/,
    );
    await expectApp(saveTaxMode(cashier, A.branchId, true), "forbidden", /Only Admins/);
    await saveTaxMode(A.ownerCtx, A.branchId, true);
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).settings.pricesIncludeTax).toBe(true);
    await saveTaxMode(A.ownerCtx, A.branchId, false);
  });

  it("gives orders a snapshot of the settings, so a later change affects new orders only", async () => {
    const before = await forTenant(A.ownerCtx, (tx) => snapshotOrderSettings(tx, A.branchId));
    await saveTaxMode(A.ownerCtx, A.branchId, !before.pricesIncludeTax);
    const after = await forTenant(A.ownerCtx, (tx) => snapshotOrderSettings(tx, A.branchId));
    expect(after.pricesIncludeTax).toBe(!before.pricesIncludeTax);
    expect(before).toMatchObject({
      orderConfirmationRequired: expect.any(Boolean),
      confirmationTimeoutMinutes: 5,
    });
    await saveTaxMode(A.ownerCtx, A.branchId, before.pricesIncludeTax);
    await expectApp(
      forTenant(B.ownerCtx, (tx) => snapshotOrderSettings(tx, A.branchId)),
      "not_found",
    );
  });

  it("validates ranges and opening hours", async () => {
    await expectApp(
      saveOrderingSettings(A.ownerCtx, A.branchId, {
        orderConfirmationRequired: true,
        confirmationTimeoutMinutes: 0,
        orderingEnabled: true,
        staleSessionAlertHours: 4,
      }),
      "validation_failed",
    );
    await saveHours(A.ownerCtx, A.branchId, [
      { weekday: 1, opensAt: "09:00", closesAt: "15:00" },
      { weekday: 1, opensAt: "18:00", closesAt: "01:00" },
    ]);
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).hours).toHaveLength(2);
    await expectApp(
      saveHours(A.ownerCtx, A.branchId, [
        { weekday: 2, opensAt: "09:00", closesAt: "15:00" },
        { weekday: 2, opensAt: "14:00", closesAt: "18:00" },
      ]),
      "validation_failed",
    );
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).hours).toHaveLength(2);
  });

  it("saves outlet details and refuses a bad time zone", async () => {
    await saveOutletDetails(A.ownerCtx, A.branchId, {
      name: "Main outlet",
      timezone: "Asia/Kolkata",
      businessDayCutoff: "05:00",
      city: "Pune",
    });
    const d = (await getOutletSettings(A.ownerCtx, A.branchId)).details;
    expect(d).toMatchObject({ name: "Main outlet", city: "Pune", businessDayCutoff: "05:00" });
    await expectApp(
      saveOutletDetails(A.ownerCtx, A.branchId, {
        name: "Main outlet",
        timezone: "Mars/Olympus",
        businessDayCutoff: "05:00",
      }),
      "validation_failed",
    );
  });

  it("keeps the state to the Indian list and stores the listed spelling", async () => {
    const base = { name: "Main outlet", timezone: "Asia/Kolkata", businessDayCutoff: "05:00" };
    await saveOutletDetails(A.ownerCtx, A.branchId, { ...base, state: "madhya pradesh" });
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).details.state).toBe("Madhya Pradesh");
    await expectApp(saveOutletDetails(A.ownerCtx, A.branchId, { ...base, state: "California" }), "validation_failed");
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).details.state).toBe("Madhya Pradesh");
    await saveOutletDetails(A.ownerCtx, A.branchId, { ...base, state: null });
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).details.state).toBeNull();
  });

  it("adds another outlet by copying settings, hours and counters, and switches to multi-outlet", async () => {
    await createStation(A.ownerCtx, A.branchId, { name: "Bar" });
    await saveServiceCharge(A.ownerCtx, A.branchId, {
      enabled: true,
      ratePercent: 5,
      taxable: false,
    });
    const { branchId } = await addOutlet(A.ownerCtx, {
      name: "Second branch",
      copyFromBranchId: A.branchId,
    });
    const copy = await getOutletSettings(A.ownerCtx, branchId);
    expect(copy.hours).toHaveLength(2);
    expect(copy.details.timezone).toBe("Asia/Kolkata");
    expect((await listStations(A.ownerCtx, branchId)).map((s) => s.key).sort()).toEqual([
      "bar",
      "kitchen",
    ]);
    expect(await getServiceCharge(A.ownerCtx, branchId)).toMatchObject({
      enabled: true,
      rateBp: 500,
    });
    expect((await listOutlets(A.ownerCtx)).some((o) => o.id === branchId)).toBe(true);
    const profile = (await getOnboarding(A.ownerCtx)).profile;
    expect(profile.outletMode).toBe("multi");
  });

  it("only offers outlets a person can reach", async () => {
    const mine = await listOutlets(cashier);
    expect(mine.map((o) => o.id)).toEqual([A.branchId]);
  });
});

describe("page address (Tech_2.3)", () => {
  it("claims a handle in lowercase, rejects reserved and badly shaped ones, and refuses a taken one", async () => {
    expect((await setHandle(A.ownerCtx, "Spice-Route")).handle).toBe("spice-route");
    expect(await getCurrentHandle(A.ownerCtx)).toBe("spice-route");
    await expectApp(setHandle(A.ownerCtx, "app"), "validation_failed");
    await expectApp(setHandle(A.ownerCtx, "a_b"), "validation_failed");
    await expectApp(setHandle(B.ownerCtx, "SPICE-ROUTE"), "conflict");
  });

  it("answers availability with suggestions", async () => {
    expect(await checkHandleAvailability({ handle: "brand-new-place" }, "k1")).toMatchObject({
      status: "available",
    });
    const taken = await checkHandleAvailability({ handle: "spice-route", city: "Pune" }, "k2");
    expect(taken.status).toBe("taken");
    expect(taken.status === "taken" && taken.suggestions.length).toBeGreaterThan(0);
    expect(
      await checkHandleAvailability(
        { handle: "spice-route", currentOrganizationId: A.orgId },
        "k3",
      ),
    ).toMatchObject({ status: "yours" });
    expect(await checkHandleAvailability({ handle: "x" }, "k4")).toMatchObject({
      status: "invalid",
    });
  });

  it("keeps the old address working after a change (it redirects)", async () => {
    await setHandle(A.ownerCtx, "spice-route-pune");
    expect(await resolveHandle("spice-route-pune")).toMatchObject({
      organizationId: A.orgId,
      redirect: false,
    });
    expect(await resolveHandle("SPICE-ROUTE")).toMatchObject({
      organizationId: A.orgId,
      currentHandle: "spice-route-pune",
      redirect: true,
    });
    // Another restaurant cannot take a retired address.
    await expectApp(setHandle(B.ownerCtx, "spice-route"), "conflict");
    // The owner can take it back.
    await setHandle(A.ownerCtx, "spice-route");
    expect(await resolveHandle("spice-route-pune")).toMatchObject({ redirect: true });
    expect(await resolveHandle("nothing-here")).toBeNull();
  });

  it("gives each outlet its own address inside the restaurant", async () => {
    expect((await setOutletHandle(A.ownerCtx, A.branchId, "main-street")).handle).toBe(
      "main-street",
    );
    await expectApp(setOutletHandle(A.ownerCtx, A.secondBranchId, "main-street"), "conflict");
  });

  it("saves public page settings and refuses a bad colour or link", async () => {
    const page = await getPublicPageSettings(A.ownerCtx);
    const saved = await savePublicPageSettings(A.ownerCtx, {
      ...page,
      accentCustom: undefined,
      published: true,
      tagline: "Slow food",
      socialLinks: { instagram: "https://instagram.com/spice" },
    });
    expect(saved).toMatchObject({ published: true, tagline: "Slow food" });
    await expectApp(
      savePublicPageSettings(A.ownerCtx, { ...page, accent: "custom", accentCustom: "red" }),
      "validation_failed",
      /six hex digits/,
    );
    await expectApp(
      savePublicPageSettings(A.ownerCtx, {
        ...page,
        accentCustom: undefined,
        socialLinks: { instagram: "javascript:alert(1)" },
      }),
      "validation_failed",
    );
    const ok = await savePublicPageSettings(A.ownerCtx, {
      ...page,
      accent: "custom",
      accentCustom: "#8B1A1A",
    });
    expect(ok.accentCustom).toBe("#8b1a1a");
  });
});

describe("tables, areas and QR codes (Tech_2.4)", () => {
  it("creates tables in bulk with a live QR for each, all or nothing", async () => {
    const area = await createArea(A.ownerCtx, A.branchId, "Indoor");
    expect(
      (
        await bulkCreateTables(A.ownerCtx, A.branchId, {
          from: 1,
          to: 20,
          seats: 4,
          areaId: area.id,
        })
      ).created,
    ).toBe(20);
    const list = await listTables(A.ownerCtx, A.branchId);
    expect(list).toHaveLength(20);
    expect(list.every((t) => t.hasLiveQr && t.areaName === "Indoor")).toBe(true);
    // A clash anywhere in the range creates nothing.
    await expectApp(
      bulkCreateTables(A.ownerCtx, A.branchId, { from: 18, to: 25 }),
      "conflict",
      /already exist/,
    );
    expect(await listTables(A.ownerCtx, A.branchId)).toHaveLength(20);
    await expectApp(
      bulkCreateTables(A.ownerCtx, A.branchId, { from: 5, to: 1 }),
      "validation_failed",
    );
    await expectApp(
      bulkCreateTables(A.ownerCtx, A.branchId, { from: 1, to: 500 }),
      "validation_failed",
    );
    expect(await forTenant(A.ownerCtx, (tx) => countTablesWithLiveQr(tx))).toBe(20);
  });

  it("creates tables of several sizes in one go, numbered straight through, all or nothing", async () => {
    const outdoor = await createArea(A.ownerCtx, A.secondBranchId, "Rooftop");
    const made = await bulkCreateTableGroups(A.ownerCtx, A.secondBranchId, {
      groups: [
        { count: 5, seats: 4 },
        { count: 6, seats: 6, areaId: outdoor.id },
      ],
    });
    expect(made).toEqual({ created: 11, seats: 56 });
    const list = await listTables(A.ownerCtx, A.secondBranchId);
    const byLabel = new Map(list.map((t) => [t.label, t]));
    expect(byLabel.get("Table 1")?.seats).toBe(4);
    expect(byLabel.get("Table 5")?.seats).toBe(4);
    expect(byLabel.get("Table 6")?.seats).toBe(6);
    expect(byLabel.get("Table 11")?.seats).toBe(6);
    expect(byLabel.get("Table 6")?.areaName).toBe("Rooftop");
    expect(byLabel.get("Table 1")?.areaName).toBeNull();
    expect(list.every((t) => t.hasLiveQr)).toBe(true);
    // Names that already exist make the whole batch fail, and nothing is added.
    await expectApp(bulkCreateTableGroups(A.ownerCtx, A.secondBranchId, { groups: [{ count: 2, seats: 2 }] }), "conflict", /already exist/);
    await expectApp(bulkCreateTableGroups(A.ownerCtx, A.secondBranchId, { from: 50, groups: [{ count: 150, seats: 2 }, { count: 60, seats: 2 }] }), "validation_failed");
    await expectApp(bulkCreateTableGroups(A.ownerCtx, A.secondBranchId, { from: 50, groups: [{ count: 2, seats: 0 }] }), "validation_failed");
    await expectApp(bulkCreateTableGroups(A.ownerCtx, A.secondBranchId, { from: 50, groups: [] }), "validation_failed");
    expect(await listTables(A.ownerCtx, A.secondBranchId)).toHaveLength(11);
  });

  it("stores only a hash of the token and an encrypted copy", async () => {
    const rows = await forTenant(A.ownerCtx, (tx) => tx.select().from(qrCredentials));
    const first = rows[0];
    expect(first?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first?.tokenEncrypted).not.toContain(first?.tokenHash ?? "x");
  });

  it("renders a scannable code that stays the same until replaced", async () => {
    const t = (await listTables(A.ownerCtx, A.branchId))[0]!;
    const one = await getTableQr(A.ownerCtx, t.id);
    const again = await getTableQr(A.ownerCtx, t.id);
    expect(one.url).toBe(again.url);
    expect(one.url).toMatch(/\/t\/[A-Za-z0-9_-]{22}$/);
    expect(one.svg).toContain("<svg");
  });

  it("replaces a code: the old one stops working and the new one is live", async () => {
    const t = (await listTables(A.ownerCtx, A.branchId))[1]!;
    const before = await getTableQr(A.ownerCtx, t.id);
    await rotateQr(A.ownerCtx, t.id);
    const after = await getTableQr(A.ownerCtx, t.id);
    expect(after.url).not.toBe(before.url);
    const creds = await forTenant(A.ownerCtx, (tx) =>
      tx.select().from(qrCredentials).where(eq(qrCredentials.tableId, t.id)),
    );
    expect(creds).toHaveLength(2);
    const old = creds.find((c) => c.revokedAt !== null);
    expect(old?.replacedBy).toBe(creds.find((c) => c.revokedAt === null)?.id);
  });

  it("switches a code off, and a disabled table can be seen as disabled", async () => {
    const t = (await listTables(A.ownerCtx, A.branchId))[2]!;
    await revokeQr(A.ownerCtx, t.id);
    await expectApp(getTableQr(A.ownerCtx, t.id), "not_found", /no active QR/);
    await updateTable(A.ownerCtx, t.id, { status: "disabled" });
    expect((await listTables(A.ownerCtx, A.branchId)).find((x) => x.id === t.id)).toMatchObject({
      status: "disabled",
      hasLiveQr: false,
    });
  });

  it("builds the print sheet from live codes only", async () => {
    const cards = await listQrCards(A.ownerCtx, A.branchId);
    expect(cards.length).toBe(19);
    expect(cards.every((c) => c.svg.includes("<svg"))).toBe(true);
  });

  it("rejects duplicate table names and an area from another outlet", async () => {
    await expectApp(
      createTable(A.ownerCtx, A.branchId, { label: "table 1", seats: 2 }),
      "conflict",
    );
    const other = await createArea(A.ownerCtx, A.secondBranchId, "Garden");
    await expectApp(
      createTable(A.ownerCtx, A.branchId, { label: "Special", seats: 2, areaId: other.id }),
      "not_found",
    );
  });

  it("removes an area but keeps its tables", async () => {
    const area = (await listAreas(A.ownerCtx, A.branchId))[0]!;
    await deleteArea(A.ownerCtx, area.id);
    const list = await listTables(A.ownerCtx, A.branchId);
    expect(list).toHaveLength(20);
    expect(list.every((t) => t.areaId === null)).toBe(true);
  });

  it("limits who can manage tables and QR codes", async () => {
    await expectApp(createTable(cashier, A.branchId, { label: "Nope", seats: 2 }), "forbidden");
    await expectApp(
      rotateQr(cashier, (await listTables(A.ownerCtx, A.branchId))[0]!.id),
      "forbidden",
    );
  });
});

describe("kitchen counters (Tech_2.5)", () => {
  it("adds, renames and removes counters but never the default one", async () => {
    const dosa = await createStation(A.ownerCtx, A.secondBranchId, { name: "Dosa counter" });
    expect(dosa.key).toBe("dosa_counter");
    const renamed = await renameStation(A.ownerCtx, dosa.id, "Dosa station");
    expect(renamed.name).toBe("Dosa station");
    await expectApp(
      createStation(A.ownerCtx, A.secondBranchId, { name: "Dosa counter" }),
      "conflict",
    );
    await deleteStation(A.ownerCtx, dosa.id);
    const def = (await listStations(A.ownerCtx, A.secondBranchId)).find((s) => s.isDefault)!;
    await expectApp(deleteStation(A.ownerCtx, def.id), "rule_violation", /cannot be removed/);
    expect(stationScreensVisible(await listStations(A.ownerCtx, A.branchId))).toBe(true);
  });
});

describe("taxes and service charge (Tech_2.6)", () => {
  it("validates GSTIN with its check character and offers standard slabs to a registered restaurant", async () => {
    const body = "27AAPFU0939F1Z";
    const gstin = body + gstinCheckChar(body);
    await expectField(
      saveTaxDetails(A.ownerCtx, {
        gstRegistered: true,
        legalName: "Spice Route LLP",
        gstin: gstin.slice(0, 14) + "X",
      }),
      "gstin",
      /does not match|check/i,
    );
    await expectField(
      saveTaxDetails(A.ownerCtx, { gstRegistered: true, gstin }),
      "legalName",
      /legal name/i,
    );
    const saved = await saveTaxDetails(A.ownerCtx, {
      gstRegistered: true,
      legalName: "Spice Route LLP",
      gstin: gstin.toLowerCase(),
    });
    expect(saved).toMatchObject({ gstRegistered: true, gstin, decided: true });
    const { current } = await listTaxRates(A.ownerCtx);
    expect(current.map((r) => r.rateBp).sort((a, b) => a - b)).toEqual([500, 1200, 1800]);
    // Saving again does not duplicate the slabs.
    await saveTaxDetails(A.ownerCtx, { gstRegistered: true, legalName: "Spice Route LLP", gstin });
    expect((await listTaxRates(A.ownerCtx)).history).toHaveLength(3);
  });

  it("never edits a rate: a change is a new dated row and the past keeps the old rate", async () => {
    await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 6, validFrom: "2099-04-01" });
    const { history, current } = await listTaxRates(A.ownerCtx);
    expect(
      history
        .filter((r) => r.name === "GST 5%")
        .map((r) => r.rateBp)
        .sort(),
    ).toEqual([500, 600]);
    expect(current.find((r) => r.name === "GST 5%")?.rateBp).toBe(500);
  });

  it("counts a 'not registered' answer as the tax decision", async () => {
    expect((await getTaxDetails(B.ownerCtx)).decided).toBe(false);
    await saveTaxDetails(B.ownerCtx, { gstRegistered: false });
    expect(await getTaxDetails(B.ownerCtx)).toMatchObject({
      gstRegistered: false,
      gstin: null,
      decided: true,
    });
    expect((await listTaxRates(B.ownerCtx)).history).toHaveLength(0);
  });

  it("saves the service charge per outlet and keeps taxes Admin-only", async () => {
    expect(
      await saveServiceCharge(A.ownerCtx, A.secondBranchId, {
        enabled: true,
        ratePercent: 10,
        taxable: true,
      }),
    ).toMatchObject({ rateBp: 1000, taxable: true });
    await expectApp(
      saveServiceCharge(A.ownerCtx, A.secondBranchId, {
        enabled: true,
        ratePercent: 45,
        taxable: true,
      }),
      "validation_failed",
    );
    await expectApp(saveTaxDetails(cashier, { gstRegistered: false }), "forbidden");
    await expectApp(addTaxRate(cashier, { name: "X", ratePercent: 1 }), "forbidden");
  });
});

describe("go-live checklist (Tech_2.7)", () => {
  it("is computed from real data and reaches ready only when every required item is done", async () => {
    const fresh = await getSetupChecklist(B.ownerCtx);
    const done = (id: string) => fresh.items.find((i) => i.id === id)?.done;
    expect(done("name")).toBe(true);
    expect(done("outlet")).toBe(true);
    expect(done("tables")).toBe(false);
    expect(done("address")).toBe(false);
    expect(fresh.ready).toBe(false);
    // The menu and the test order have no screen yet, so they show no button.
    expect(fresh.items.find((i) => i.id === "menu")?.href).toBeNull();
    expect(fresh.items.find((i) => i.id === "test")?.href).toBeNull();

    await setHandle(B.ownerCtx, "globex-grill");
    await bulkCreateTables(B.ownerCtx, B.branchId, { from: 1, to: 3 });
    const mid = await getSetupChecklist(B.ownerCtx);
    expect(mid.items.find((i) => i.id === "tables")?.done).toBe(true);
    expect(mid.items.find((i) => i.id === "address")?.done).toBe(true);
    expect(mid.items.find((i) => i.id === "tax")?.done).toBe(true);
    expect(mid.ready).toBe(false);

    registerChecklistProbe("menu", async () => true);
    registerChecklistProbe("test", async () => true);
    const ready = await getSetupChecklist(B.ownerCtx);
    expect(ready.ready).toBe(true);
    expect(ready.handle).toBe("globex-grill");
    expect(ready.doneCount).toBeLessThanOrEqual(ready.total);
  });

  it("is visible to people with settings access only", async () => {
    await expectApp(getSetupChecklist(cashier), "forbidden");
  });
});

describe("a row can never point at another restaurant (defence in depth)", () => {
  it("refuses, in the database, a station or table whose outlet belongs to someone else", async () => {
    await expectRejection(
      withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
        tx
          .insert(stations)
          .values({ organizationId: A.orgId, branchId: B.branchId, key: "sneaky", name: "Sneaky" }),
      ),
      /foreign key|violates/i,
    );
    await expectRejection(
      withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
        tx
          .insert(tables)
          .values({ organizationId: A.orgId, branchId: B.branchId, label: "Sneaky", seats: 2 }),
      ),
      /foreign key|violates/i,
    );
  });

  it("answers an id that is not an id with the same not-found as a missing row", async () => {
    await expectApp(getTableQr(A.ownerCtx, "not-a-uuid"), "not_found");
    await expectApp(listStations(A.ownerCtx, "not-a-uuid"), "not_found");
    await expectApp(deleteArea(A.ownerCtx, "../../etc"), "not_found");
    await expectApp(getServiceCharge(A.ownerCtx, "x"), "not_found");
    expect(await listQrCards(A.ownerCtx, A.branchId, ["nope"])).toHaveLength(0);
  });

  it("refuses an outlet scope that names a different restaurant's outlet when assigning staff", async () => {
    const ctx = (await loadTenantContext({ userId: A.owner.id, orgId: A.orgId })) as TenantContext;
    await expectApp(getOutletSettings(ctx, B.branchId), "not_found");
  });
});
