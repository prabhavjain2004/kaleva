import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESERVED_HANDLES, slugify, suggestHandles, validateHandle } from "./handle-rules";

describe("validateHandle", () => {
  it("accepts lowercase letters, digits and single hyphens, and lowercases input", () => {
    expect(validateHandle("hoteldeepali")).toEqual({ ok: true, handle: "hoteldeepali" });
    expect(validateHandle("HOTELDEEPALI")).toEqual({ ok: true, handle: "hoteldeepali" });
    expect(validateHandle("hotel-deepali-2")).toEqual({ ok: true, handle: "hotel-deepali-2" });
  });
  it("rejects bad shapes with a helpful message", () => {
    expect(validateHandle("")).toMatchObject({ ok: false, reason: "empty" });
    expect(validateHandle("ab")).toMatchObject({ ok: false, reason: "length" });
    expect(validateHandle("a".repeat(41))).toMatchObject({ ok: false, reason: "length" });
    for (const bad of ["hotel_deepali", "hotel--deepali", "-hotel", "hotel-", "hotel deepali", "hotel.deepali", "hôtel", "<script>"]) {
      expect(validateHandle(bad), bad).toMatchObject({ ok: false, reason: expect.stringMatching(/format|length/) });
    }
    expect(validateHandle("hotel_deepali")).toMatchObject({ message: "Not allowed. Use letters, numbers and dashes." });
  });
  it("keeps product words for the product", () => {
    for (const w of ["app", "platform", "api", "login", "signup", "t", "r", "kaleva"]) {
      const r = validateHandle(w);
      expect(r.ok, w).toBe(false);
    }
    expect(validateHandle("platform")).toMatchObject({ reason: "reserved" });
  });
});

describe("slugify and suggestions", () => {
  it("makes a handle from a name", () => {
    expect(slugify("Hotel Deepali & Sons")).toBe("hotel-deepali-sons");
    expect(slugify("  Café Zoé!! ")).toBe("cafe-zoe");
  });
  it("suggests the city and numbers, never an invalid or reserved word", () => {
    const s = suggestHandles("hoteldeepali", { city: "Pune" });
    expect(s[0]).toBe("hoteldeepali-pune");
    expect(s.length).toBeLessThanOrEqual(3);
    expect(s.every((x) => validateHandle(x).ok)).toBe(true);
    expect(suggestHandles("app").every((x) => validateHandle(x).ok)).toBe(true);
  });
});

/** Every top-level route segment under src/app must be reserved, or a restaurant could take its address (Tech_2.3.4). */
function topLevelSegments(dir: string, out = new Set<string>(), inGroup = false): Set<string> {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory()) {
      if (inGroup) continue;
      if (/^(route|page)\.tsx?$/.test(name)) continue;
      if (name === "sitemap.ts") out.add("sitemap.xml");
      if (name === "robots.ts") out.add("robots.txt");
      continue;
    }
    if (name.startsWith("(") && name.endsWith(")")) {
      topLevelSegments(full, out, true);
      continue;
    }
    if (name.startsWith("_") || name.startsWith("[") || name.startsWith("@")) continue;
    out.add(name);
  }
  return out;
}

describe("reserved handles match the routes", () => {
  it("covers every top-level route segment", () => {
    const segments = [...topLevelSegments(join(process.cwd(), "src", "app"))];
    expect(segments.length).toBeGreaterThan(5);
    const missing = segments.filter((s) => !RESERVED_HANDLES.has(s));
    expect(missing).toEqual([]);
  });
});
