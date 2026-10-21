import { AA_TEXT, contrastRatio, isHexColour, normaliseHex, readableTextOn } from "./color";

/**
 * Restaurant theme presets (UX_0.6.5). Public restaurant pages and the table menu apply one
 * preset plus one accent. Owners pick from the lists. A custom colour is accepted only when
 * the server confirms contrast and computes the readable text colour.
 */
export const THEME_PRESETS = {
  classic: {
    label: "Classic",
    feel: "Elegant, traditional",
    heading: "var(--font-playfair)",
    body: "var(--font-karla)",
  },
  modern: {
    label: "Modern",
    feel: "Contemporary",
    heading: "var(--font-bricolage)",
    body: "var(--font-plex-sans)",
  },
  street: {
    label: "Street",
    feel: "Bold, casual",
    heading: "var(--font-archivo)",
    body: "var(--font-plex-sans)",
  },
  minimal: {
    label: "Minimal",
    feel: "Quiet, neutral",
    heading: "var(--font-plex-sans)",
    body: "var(--font-plex-sans)",
  },
} as const;

export type ThemePresetId = keyof typeof THEME_PRESETS;
export const THEME_PRESET_IDS = Object.keys(THEME_PRESETS) as ThemePresetId[];

/** Mirrors the accent primitives in globals.css. White text on each must reach 4.5:1 (checked in a test). */
export const ACCENT_CHOICES = {
  chilli: { label: "Chilli", hex: "#b3261e" },
  saffron: { label: "Saffron", hex: "#b45a0a" },
  basil: { label: "Basil", hex: "#2e7d32" },
  teal: { label: "Teal", hex: "#0f6e7d" },
  plum: { label: "Plum", hex: "#7b2d6e" },
  indigo: { label: "Indigo", hex: "#3949ab" },
  charcoal: { label: "Charcoal", hex: "#262b33" },
  rose: { label: "Rose", hex: "#c2185b" },
} as const;

export type AccentId = keyof typeof ACCENT_CHOICES;
export const ACCENT_IDS = Object.keys(ACCENT_CHOICES) as AccentId[];

export type ResolvedTheme = {
  preset: ThemePresetId;
  accent: string;
  onAccent: string;
};

export type CustomAccentResult =
  { ok: true; accent: string; onAccent: string; ratio: number } | { ok: false; reason: string };

/** Validates a custom accent: it must be a hex colour that carries readable text at AA. */
export function validateCustomAccent(input: string): CustomAccentResult {
  if (!isHexColour(input))
    return { ok: false, reason: "Enter a colour as six hex digits, for example #B3261E." };
  const accent = normaliseHex(input);
  const { colour, ratio } = readableTextOn(accent);
  if (ratio < AA_TEXT) {
    return {
      ok: false,
      reason: "That colour is too close to the text colour. Choose a darker or lighter shade.",
    };
  }
  return { ok: true, accent, onAccent: colour, ratio };
}

export function resolveTheme(
  preset: ThemePresetId,
  accent: AccentId | { custom: string },
): ResolvedTheme {
  if (typeof accent === "string") {
    const hex = ACCENT_CHOICES[accent].hex;
    return { preset, accent: hex, onAccent: readableTextOn(hex).colour };
  }
  const result = validateCustomAccent(accent.custom);
  if (!result.ok) throw new RangeError(result.reason);
  return { preset, accent: result.accent, onAccent: result.onAccent };
}

/** Inline CSS variables for a page root. Values come only from the validated lists above. */
export function themeStyle(theme: ResolvedTheme): Record<string, string> {
  const p = THEME_PRESETS[theme.preset];
  return {
    "--color-restaurant-accent": theme.accent,
    "--color-restaurant-on-accent": theme.onAccent,
    "--font-restaurant-heading": p.heading,
    "--font-restaurant-body": p.body,
  };
}

export { contrastRatio };
