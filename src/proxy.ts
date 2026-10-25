import { NextResponse, type NextRequest } from "next/server";
import { isHiddenPath } from "@/lib/hidden-features";
import { isNoReferrerPath, securityHeaders } from "@/lib/security/headers";

/**
 * Runs before every route (Next 16 `proxy`, formerly middleware). It does three things:
 *  1. adds the security headers and a per-request nonce (Tech_1.8.2),
 *  2. keeps the three identity realms apart: /app needs the staff cookie, /platform needs the platform
 *     cookie, and a cookie from one realm is never looked at for the other (Tech_1.1.5),
 *  3. redirects to the right sign-in when the cookie is missing. This is only a first gate. Every page,
 *     Server Action and Route Handler validates the session against the database itself.
 */
const STAFF_COOKIES = ["kaleva.session_token", "__Secure-kaleva.session_token"];
const PLATFORM_COOKIE = "kaleva_platform";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const dev = process.env.NODE_ENV === "development";
  const https = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";

  if (isHiddenPath(pathname)) {
    // Switched-off screens answer like a page that does not exist (braindump A97).
    const response = NextResponse.rewrite(new URL("/_hidden-feature", request.url), { status: 404 });
    apply(response, securityHeaders({ pathname, nonce: "x", dev, https }), pathname);
    return response;
  }

  if (pathname === "/app" || pathname.startsWith("/app/")) {
    if (!STAFF_COOKIES.some((c) => request.cookies.has(c))) {
      const url = new URL("/sign-in", request.url);
      url.searchParams.set("next", `${pathname}${search}`);
      return redirect(url, request, dev, https);
    }
  }
  if (pathname.startsWith("/platform") && pathname !== "/platform/login") {
    if (!request.cookies.has(PLATFORM_COOKIE)) {
      return redirect(new URL("/platform/login", request.url), request, dev, https);
    }
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  const headers = securityHeaders({ pathname, nonce, dev, https });
  // Next reads the CSP from the request headers to put the nonce on its own scripts.
  requestHeaders.set("Content-Security-Policy", headers["Content-Security-Policy"] ?? "");
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  apply(response, headers, pathname);
  return response;
}

function redirect(url: URL, request: NextRequest, dev: boolean, https: boolean) {
  const response = NextResponse.redirect(url);
  apply(response, securityHeaders({ pathname: request.nextUrl.pathname, nonce: "x", dev, https }), request.nextUrl.pathname);
  return response;
}

function apply(response: NextResponse, headers: Record<string, string>, pathname: string) {
  for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
  if (isNoReferrerPath(pathname)) response.headers.set("Referrer-Policy", "no-referrer");
  // Private surfaces are never indexed: the staff app, the console, table links, receipts and the scanner (Tech_4.1.5).
  const private_ = ["/app", "/platform", "/t/", "/r/", "/scan", "/pay/", "/unsubscribe/", "/api/exports/"].some((p) => pathname === p || pathname.startsWith(p.endsWith("/") ? p : `${p}/`) || pathname.startsWith(p));
  response.headers.set("X-Robots-Tag", private_ ? "noindex, nofollow" : "");
  if (!response.headers.get("X-Robots-Tag")) response.headers.delete("X-Robots-Tag");
}

export const config = {
  // Everything except static assets and image optimisation.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|theme-init.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|xml)$).*)"],
};
