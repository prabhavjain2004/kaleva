import { AppError } from "../errors";

/**
 * Request helpers shared by Route Handlers and Server Actions.
 */
export type RequestMeta = { ip: string | null; userAgent: string | null };

/**
 * The caller's address. Only headers set by the hosting platform are trusted: Vercel sets
 * x-real-ip and x-vercel-forwarded-for. A plain x-forwarded-for from the client is used only
 * when no platform header exists (local development), and only its first value.
 */
export function clientIp(headers: Headers): string | null {
  const platform = headers.get("x-vercel-forwarded-for") ?? headers.get("x-real-ip");
  if (platform) return platform.split(",")[0]?.trim() || null;
  const forwarded = headers.get("x-forwarded-for");
  return forwarded ? (forwarded.split(",")[0]?.trim() ?? null) : null;
}

export function requestMeta(headers: Headers): RequestMeta {
  return { ip: clientIp(headers), userAgent: headers.get("user-agent")?.slice(0, 300) ?? null };
}

/**
 * CSRF defence for cookie-authenticated Route Handlers (Tech_1.1.4): with sameSite=lax cookies
 * this adds an Origin check on every mutating request. A request with no Origin header is
 * accepted only when it is not a browser form post (same-origin fetches always send one).
 */
export function assertSameOrigin(request: Request, allowedOrigin: string): void {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const origin = request.headers.get("origin");
  if (!origin) {
    if (request.headers.get("sec-fetch-site") === "cross-site")
      throw AppError.forbidden("That request was blocked.");
    return;
  }
  const allowed = new URL(allowedOrigin).origin;
  const host = request.headers.get("host");
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    throw AppError.forbidden("That request was blocked.");
  }
  if (o.origin !== allowed && o.host !== host)
    throw AppError.forbidden("That request was blocked.");
}
