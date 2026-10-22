import { resolveTheme, themeStyle, type AccentId, type ThemePresetId } from "./restaurant-theme";

/**
 * The CSS variables for a restaurant's public pages (UX_4.3.5). Anything that fails to resolve falls back to the default look, so
 * a bad stored value can never break a page. Text colour on the accent is always computed for contrast, never chosen.
 */
export function themeFor(page: {
  themePreset: ThemePresetId;
  accent: AccentId | "custom";
  accentCustom: string | null;
}): Record<string, string> {
  try {
    const accent = page.accent === "custom" ? { custom: page.accentCustom ?? "" } : page.accent;
    return themeStyle(resolveTheme(page.themePreset, accent));
  } catch {
    return themeStyle(resolveTheme("modern", "teal"));
  }
}
