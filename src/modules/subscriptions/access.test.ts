import { describe, expect, it } from "vitest";
import { DAY_MS, buildBranchAccess, modeOf, resolveAccess } from "./access";

const HOUR = 60 * 60 * 1000;
const at = (iso: string) => new Date(iso);

describe("resolveAccess: dates decide the state, never a stored status", () => {
  const now = at("2026-12-10T10:00:00Z");

  it("is active while the paid time has not ended, and trial while only a trial runs", () => {
    const paid = resolveAccess({ trialEndsAt: null, paidThrough: at("2026-12-20T00:00:00Z") }, "core", now, 24);
    expect(paid.state).toBe("active");
    expect(paid.graceEndsAt).toBeNull();
    const trial = resolveAccess({ trialEndsAt: at("2026-12-12T00:00:00Z"), paidThrough: null }, "core", now, 24);
    expect(trial.state).toBe("trial");
  });

  it("gives the core product a payment window counted from the exact end time, not midnight", () => {
    const endedAt = at("2026-12-10T03:17:00Z");
    const r = resolveAccess({ trialEndsAt: null, paidThrough: endedAt }, "core", now, 24);
    expect(r.state).toBe("grace");
    expect(r.graceEndsAt?.getTime()).toBe(endedAt.getTime() + 24 * HOUR);
    const later = resolveAccess({ trialEndsAt: null, paidThrough: endedAt }, "core", new Date(endedAt.getTime() + 24 * HOUR), 24);
    expect(later.state).toBe("expired");
    const justBefore = resolveAccess({ trialEndsAt: null, paidThrough: endedAt }, "core", new Date(endedAt.getTime() + 24 * HOUR - 1), 24);
    expect(justBefore.state).toBe("grace");
  });

  it("uses the configured number of hours", () => {
    const endedAt = at("2026-12-10T09:00:00Z");
    expect(resolveAccess({ trialEndsAt: null, paidThrough: endedAt }, "core", now, 0).state).toBe("expired");
    expect(resolveAccess({ trialEndsAt: null, paidThrough: endedAt }, "core", now, 2).state).toBe("grace");
  });

  it("never gives an add-on a payment window", () => {
    const r = resolveAccess({ trialEndsAt: null, paidThrough: at("2026-12-10T09:59:00Z") }, "addon", now, 24);
    expect(r.state).toBe("expired");
    expect(r.graceEndsAt).toBeNull();
  });

  it("treats a product that was never held as expired", () => {
    expect(resolveAccess({ trialEndsAt: null, paidThrough: null }, "core", now, 24).state).toBe("expired");
  });

  it("keeps the longer of a paid period and a trial", () => {
    const r = resolveAccess(
      { trialEndsAt: at("2026-12-30T00:00:00Z"), paidThrough: at("2026-12-11T00:00:00Z") },
      "core",
      now,
      24,
    );
    expect(r.state).toBe("active");
    expect(r.endsAt?.toISOString()).toBe("2026-12-30T00:00:00.000Z");
  });

  it("counts a 30-day period as exactly 30 times 24 hours", () => {
    const start = at("2026-11-05T00:00:00Z");
    expect(new Date(start.getTime() + 30 * DAY_MS).toISOString()).toBe("2026-12-05T00:00:00.000Z");
  });
});

describe("buildBranchAccess: add-ons depend on the core subscription", () => {
  const products = [
    { id: "core", slug: "kaleva-pos", name: "Kaleva POS", kind: "core" as const, sellable: true, sortOrder: 0 },
    { id: "inv", slug: "inventory", name: "Inventory", kind: "addon" as const, sellable: true, sortOrder: 10 },
  ];
  const row = (productId: string, paidThrough: string | null, trialEndsAt: string | null = null) => ({
    branchId: "b1",
    productId,
    source: "paid",
    trialEndsAt: trialEndsAt ? at(trialEndsAt) : null,
    paidThrough: paidThrough ? at(paidThrough) : null,
    cancelledAt: null,
  });
  const make = (rows: ReturnType<typeof row>[], now: string, overrides = new Map<string, boolean>()) =>
    buildBranchAccess({ branchId: "b1", branchName: "Main", products, rows, overrides, now: at(now), graceHours: 24 });

  it("runs everything while both are paid", () => {
    const a = make([row("core", "2026-12-20T00:00:00Z"), row("inv", "2026-12-20T00:00:00Z")], "2026-12-10T00:00:00Z");
    expect(a.mode).toBe("full");
    expect(a.addons[0]?.usable).toBe(true);
  });

  it("suspends the add-on in the payment window while POS keeps working", () => {
    const a = make([row("core", "2026-12-10T00:00:00Z"), row("inv", "2026-12-20T00:00:00Z")], "2026-12-10T05:00:00Z");
    expect(a.mode).toBe("grace");
    expect(a.core?.usable).toBe(true);
    expect(a.addons[0]?.state).toBe("active");
    expect(a.addons[0]?.usable).toBe(false);
  });

  it("restricts the outlet after the window, and an expired add-on never stops the core", () => {
    const restricted = make([row("core", "2026-12-01T00:00:00Z"), row("inv", "2026-12-20T00:00:00Z")], "2026-12-10T00:00:00Z");
    expect(restricted.mode).toBe("restricted");
    expect(restricted.core?.usable).toBe(false);
    expect(restricted.addons[0]?.usable).toBe(false);
    const addonGone = make([row("core", "2026-12-20T00:00:00Z"), row("inv", "2026-12-01T00:00:00Z")], "2026-12-10T00:00:00Z");
    expect(addonGone.mode).toBe("full");
    expect(addonGone.core?.usable).toBe(true);
    expect(addonGone.addons[0]?.state).toBe("expired");
  });

  it("lets a Super Admin override switch a product on or off", () => {
    const on = make([], "2026-12-10T00:00:00Z", new Map([["kaleva-pos", true]]));
    expect(on.mode).toBe("full");
    const off = make([row("core", "2026-12-20T00:00:00Z")], "2026-12-10T00:00:00Z", new Map([["kaleva-pos", false]]));
    expect(off.mode).toBe("restricted");
  });

  it("maps core state to a mode", () => {
    expect(modeOf({ state: "trial", endsAt: null, graceEndsAt: null })).toBe("full");
    expect(modeOf({ state: "grace", endsAt: null, graceEndsAt: null })).toBe("grace");
    expect(modeOf({ state: "expired", endsAt: null, graceEndsAt: null })).toBe("restricted");
  });
});
