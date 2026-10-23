/**
 * Security headers (Tech_1.8.2). Pure functions so they can be tested without a server.
 *
 * Content-Security-Policy has two profiles:
 *  - strict: a per-request nonce with 'strict-dynamic'. Used for everything behind sign-in, the
 *    platform console, the auth screens and the API. These pages are rendered per request anyway.
 *  - public: no nonce, so the landing page and restaurant pages can stay static and cached. Scripts
 *    are still limited to our own origin plus Next's inline bootstrap. Everything else (framing,
 *    base, forms, objects, other origins) is locked down identically.
 * See braindump A14.
 */
export type Profile = "strict" | "public";

const STRICT_PREFIXES = [
  "/app",
  "/platform",
  "/sign-in",
  "/sign-up",
  "/check-email",
  "/forgot-password",
  "/reset-password",
  "/choose-restaurant",
  "/accept",
  "/api",
  "/dev",
];

export function profileFor(pathname: string): Profile {
  return STRICT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ? "strict" : "public";
}

export function cspFor(options: { profile: Profile; nonce: string; dev: boolean; connectSrc?: string[] }): string {
  const { profile, nonce, dev } = options;
  const connect = ["'self'", ...(options.connectSrc ?? []), ...(dev ? ["ws:", "http:"] : [])];
  const script =
    profile === "strict"
      ? `'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`
      : `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`;
  // Tailwind and next/font produce inline style attributes and a style tag, so styles allow inline.
  const directives = [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

/** The camera is blocked everywhere except the scan page (Tech_1.8.2, Tech_4.3.3). */
export function permissionsPolicyFor(pathname: string): string {
  const scan = pathname === "/scan" || pathname.endsWith("/scan") || pathname.startsWith("/scan/");
  return `camera=${scan ? "(self)" : "()"}, microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()`;
}

export function securityHeaders(options: { pathname: string; nonce: string; dev: boolean; https: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Security-Policy": cspFor({ profile: profileFor(options.pathname), nonce: options.nonce, dev: options.dev }),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": permissionsPolicyFor(options.pathname),
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
  if (options.https) headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload";
  return headers;
}

/** Pages that carry a secret in their address must not leak it in the Referer header (Tech_4.1.5). */
export function isNoReferrerPath(pathname: string): boolean {
  return pathname.startsWith("/t/") || pathname.startsWith("/r/") || pathname.startsWith("/accept/") || pathname.startsWith("/pay/") || pathname.startsWith("/unsubscribe/") || pathname.startsWith("/api/exports/") || pathname.startsWith("/reset-password");
}
