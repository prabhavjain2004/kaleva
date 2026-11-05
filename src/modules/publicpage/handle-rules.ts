/**
 * Handle rules (PRD_2.3.1, Tech_2.3.1, Tech_2.3.4). A handle is the restaurant's public address name:
 * lowercase letters, digits and single hyphens, 3 to 40 characters, unique across the platform and
 * case-insensitive. Pure functions, shared by the server and by the live availability check.
 */
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 40;
const SHAPE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Words that belong to the product. Every top-level route segment under `src/app` must appear here
 * (a test compares the two), plus words that could be mistaken for the product or for a route we add later.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  // Top-level routes
  "app",
  "platform",
  "api",
  "dev",
  "t",
  "r",
  "scan",
  "sign-in",
  "sign-up",
  "check-email",
  "forgot-password",
  "reset-password",
  "choose-restaurant",
  "accept",
  "unsubscribe",
  "pay",
  "sitemap.xml",
  "robots.txt",
  // Product and account words
  "login",
  "logout",
  "signin",
  "signup",
  "register",
  "account",
  "admin",
  "administrator",
  "dashboard",
  "settings",
  "support",
  "help",
  "about",
  "contact",
  "pricing",
  "privacy",
  "refunds",
  "shipping",
  "terms",
  "security",
  "status",
  "docs",
  "blog",
  "careers",
  "demo",
  "kaleva",
  "nexgen",
  "nexgenfc",
  "www",
  "mail",
  "email",
  "static",
  "assets",
  "public",
  "health",
  "favicon",
  "null",
  "undefined",
  "menu",
  "order",
  "orders",
  "bill",
  "pay",
  "payment",
  "payments",
  "restaurant",
  "restaurants",
  "outlet",
  "outlets",
  "table",
  "tables",
  "qr",
  "new",
  "test",
]);

export type HandleCheck =
  | { ok: true; handle: string }
  | { ok: false; reason: "empty" | "length" | "format" | "reserved"; message: string };

export function normaliseHandle(input: string): string {
  return input.trim().toLowerCase();
}

export function validateHandle(input: string): HandleCheck {
  const handle = normaliseHandle(input);
  if (handle.length === 0) return { ok: false, reason: "empty", message: "Enter a page address." };
  if (handle.length < HANDLE_MIN || handle.length > HANDLE_MAX) {
    return { ok: false, reason: "length", message: `Use ${HANDLE_MIN} to ${HANDLE_MAX} characters.` };
  }
  if (!SHAPE.test(handle)) {
    return { ok: false, reason: "format", message: "Not allowed. Use letters, numbers and dashes." };
  }
  if (RESERVED_HANDLES.has(handle)) {
    return { ok: false, reason: "reserved", message: "That address is kept for Kaleva. Try another." };
  }
  return { ok: true, handle };
}

/** Turns a name into a handle candidate: "Hotel Deepali & Sons" becomes "hotel-deepali-sons". */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, HANDLE_MAX);
}

/** Up to three alternatives when a handle is taken: add the city, add a number. */
export function suggestHandles(handle: string, options: { city?: string | undefined } = {}): string[] {
  const base = slugify(handle).slice(0, HANDLE_MAX - 4);
  const out: string[] = [];
  const city = options.city ? slugify(options.city) : "";
  if (city && `${base}-${city}`.length <= HANDLE_MAX) out.push(`${base}-${city}`);
  for (const suffix of ["2", "1", "online"]) {
    const candidate = `${base}-${suffix}`;
    if (candidate.length <= HANDLE_MAX) out.push(candidate);
  }
  return [...new Set(out)].filter((c) => validateHandle(c).ok).slice(0, 3);
}
