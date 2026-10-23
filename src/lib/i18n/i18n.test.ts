import { describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, EN, LOCALES, missingKeys, parseLocale, translate, type MessageKey } from "./index";

describe("interface languages (Tech_9.7.1)", () => {
  it("falls back to English for an unknown language or a missing word", () => {
    expect(parseLocale("hi")).toBe("hi");
    expect(parseLocale("fr")).toBe(DEFAULT_LOCALE);
    expect(parseLocale(null)).toBe(DEFAULT_LOCALE);
    expect(translate("en", "cart.total")).toBe("Total");
    expect(translate("hi", "cart.total")).toBe("कुल");
  });
  it("fills placeholders and leaves unknown ones visible", () => {
    expect(translate("en", "banner.people", { table: "Table 4", count: 3 })).toBe("Table 4 · 3 people ordering");
    expect(translate("hi", "banner.people", { table: "Table 4", count: 3 })).toContain("3");
    expect(translate("en", "banner.people", { table: "T" })).toContain("{count}");
  });
  it("has a Hindi version of every sentence, so a guest never sees a half-translated screen", () => {
    for (const l of LOCALES) expect(missingKeys(l), l).toEqual([]);
    expect(Object.keys(EN).length).toBeGreaterThan(30);
  });
  it("keeps the same placeholders in every language", () => {
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
    for (const key of Object.keys(EN) as MessageKey[]) {
      const names = placeholders(EN[key]);
      const filled = translate("hi", key, Object.fromEntries(names.map((p) => [p, `<${p}>`])));
      for (const p of names) expect(filled, key).toContain(`<${p}>`);
    }
  });
});
