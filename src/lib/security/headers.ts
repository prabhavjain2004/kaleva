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

/**
 * The pay page opens Razorpay's checkout, which loads a script from, frames and talks to Razorpay's own hosts. Those hosts are
 * allowed on that one page and nowhere else, so the rest of the app keeps the tight policy.
 */
const CHECKOUT_PATH = "/app/plan/pay/";
const RAZORPAY_HOSTS = ["https://checkout.razorpay.com", "https://api.razorpay.com", "https://*.razorpay.com"];

export function isCheckoutPath(pathname: string): boolean {
  return pathname.startsWith(CHECKOUT_PATH);
}

export function cspFor(options: { profile: Profile; nonce: string; dev: boolean; connectSrc?: string[]; checkout?: boolean }): string {
  const { profile, nonce, dev } = options;
  const checkout = options.checkout === true;
  const connect = [
    "'self'",
    ...(options.connectSrc ?? []),
    ...(checkout ? RAZORPAY_HOSTS : []),
    ...(dev ? ["ws:", "http:"] : []),
  ];
  const script =
    (profile === "strict"
      ? `'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`
      : `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`) + (checkout ? ` ${RAZORPAY_HOSTS.join(" ")}` : "");
  // Tailwind and next/font produce inline style attributes and a style tag, so styles allow inline.
  const directives = [
    "default-src 'self'",
    `script-src ${script}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    ...(checkout ? [`frame-src ${RAZORPAY_HOSTS.join(" ")}`] : []),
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
  // The payment request API is off everywhere except the pay page, where Razorpay's checkout may use it (Google Pay and similar).
  const payment = isCheckoutPath(pathname) ? `(self "https://checkout.razorpay.com" "https://api.razorpay.com")` : "()";
  return `camera=${scan ? "(self)" : "()"}, microphone=(), geolocation=(), payment=${payment}, usb=(), interest-cohort=()`;
}

export function securityHeaders(options: { pathname: string; nonce: string; dev: boolean; https: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Security-Policy": cspFor({
      profile: profileFor(options.pathname),
      nonce: options.nonce,
      dev: options.dev,
      checkout: isCheckoutPath(options.pathname),
    }),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": permissionsPolicyFor(options.pathname),
    "X-Frame-Options": "DENY",
    // Razorpay's checkout may open a bank or UPI window and talk back to this page, which "same-origin" would cut off.
    "Cross-Origin-Opener-Policy": isCheckoutPath(options.pathname) ? "same-origin-allow-popups" : "same-origin",
  };
  if (options.https) headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload";
  return headers;
}

/** Pages that carry a secret in their address must not leak it in the Referer header (Tech_4.1.5). */
export function isNoReferrerPath(pathname: string): boolean {
  return pathname.startsWith("/t/") || pathname.startsWith("/r/") || pathname.startsWith("/accept/") || pathname.startsWith("/pay/") || pathname.startsWith("/unsubscribe/") || pathname.startsWith("/api/exports/") || pathname.startsWith("/reset-password");
}
