import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AA_LARGE_TEXT, AA_TEXT, contrastRatio, readableTextOn } from "./color";
import { ACCENT_CHOICES, resolveTheme, validateCustomAccent } from "./restaurant-theme";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function primitive(name: string): string {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(css);
  if (!m?.[1]) throw new Error(`Missing primitive --${name}`);
  return m[1];
}

describe("design tokens (UX_0.6.2)", () => {
  const pairs: Array<[string, string, string, number]> = [
    ["text on page (light)", "ink-900", "slate-50", AA_TEXT],
    ["text on surface (light)", "ink-900", "white", AA_TEXT],
    ["muted text on page (light)", "slate-600", "slate-50", AA_TEXT],
    ["muted text on surface (light)", "slate-600", "white", AA_TEXT],
    ["primary on surface (light)", "teal-600", "white", AA_TEXT],
    ["on-primary on primary (light)", "white", "teal-600", AA_TEXT],
    ["primary hover with white text", "white", "teal-700", AA_TEXT],
    ["success on surface", "green-600", "white", AA_TEXT],
    ["success on page", "green-600", "slate-50", AA_TEXT],
    ["warning on page", "amber-600", "slate-50", AA_TEXT],
    ["danger on page", "red-600", "slate-50", AA_TEXT],
    ["info on page", "blue-600", "slate-50", AA_TEXT],
    ["warning on surface", "amber-600", "white", AA_TEXT],
    ["danger on surface", "red-600", "white", AA_TEXT],
    ["info on surface", "blue-600", "white", AA_TEXT],
    ["queued state on surface", "slate-500", "white", AA_TEXT],
    ["text on page (dark)", "fog-100", "night-950", AA_TEXT],
    ["text on surface (dark)", "fog-100", "night-900", AA_TEXT],
    ["muted text on surface (dark)", "fog-400", "night-900", AA_TEXT],
    ["primary on surface (dark)", "teal-300", "night-900", AA_TEXT],
    ["on-primary on primary (dark)", "ink-900", "teal-300", AA_TEXT],
    ["success on surface (dark)", "green-400", "night-900", AA_TEXT],
    ["warning on surface (dark)", "amber-400", "night-900", AA_TEXT],
    ["danger on surface (dark)", "red-400", "night-900", AA_TEXT],
    ["info on surface (dark)", "blue-400", "night-900", AA_TEXT],
    ["focus ring on surface (light)", "teal-500", "white", AA_LARGE_TEXT],
    ["focus ring on surface (dark)", "teal-300", "night-900", AA_LARGE_TEXT],
  ];
  it.each(pairs)("%s reaches the required contrast", (_name, fg, bg, min) => {
    const hex = (n: string) => (n === "white" ? "#ffffff" : primitive(n));
    expect(contrastRatio(hex(fg), hex(bg))).toBeGreaterThanOrEqual(min);
  });

  it("turmeric is never text on white (it fails AA), so it stays a highlight", () => {
    expect(contrastRatio(primitive("turmeric-500"), "#ffffff")).toBeLessThan(AA_TEXT);
  });

  it("keeps accent hex values in sync with the CSS primitives", () => {
    for (const [id, choice] of Object.entries(ACCENT_CHOICES)) {
      expect(primitive(`accent-${id}`).toLowerCase()).toBe(choice.hex);
    }
  });
});

describe("restaurant accents (UX_0.6.5)", () => {
  it.each(Object.entries(ACCENT_CHOICES))("white text on %s reaches 4.5:1", (_id, choice) => {
    expect(contrastRatio("#ffffff", choice.hex)).toBeGreaterThanOrEqual(AA_TEXT);
  });
  it("resolves a preset accent with white text", () => {
    expect(resolveTheme("modern", "basil").onAccent).toBe("#ffffff");
  });
  it("accepts a custom colour only when readable text exists", () => {
    expect(validateCustomAccent("#0f6e7d").ok).toBe(true);
    const mid = validateCustomAccent("#777777");
    expect(mid.ok).toBe(false);
    expect(validateCustomAccent("teal").ok).toBe(false);
    expect(readableTextOn("#f2b33d").colour).toBe("#12161c");
  });
});
