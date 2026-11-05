import { describe, expect, it } from "vitest";
import { cspFor, isCheckoutPath, isNoReferrerPath, permissionsPolicyFor, profileFor, securityHeaders } from "./headers";

describe("content security policy", () => {
  it("uses a nonce and strict-dynamic behind sign-in", () => {
    const csp = cspFor({ profile: profileFor("/app/orders"), nonce: "abc123", dev: false });
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });
  it("keeps public pages static-friendly but locked down", () => {
    const csp = cspFor({ profile: profileFor("/hoteldeepali"), nonce: "n", dev: false });
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("nonce-");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });
  it("chooses the strict profile for auth, platform and API routes", () => {
    for (const p of ["/sign-in", "/platform/login", "/api/orders", "/accept/abc", "/app"]) expect(profileFor(p)).toBe("strict");
    for (const p of ["/", "/hoteldeepali", "/hoteldeepali/indiranagar", "/t/abc"]) expect(profileFor(p)).toBe("public");
  });
  it("allows eval only in development", () => {
    expect(cspFor({ profile: "strict", nonce: "n", dev: true })).toContain("'unsafe-eval'");
  });
});

describe("the pay page", () => {
  it("lets Razorpay's checkout load, frame and connect on the pay page only", () => {
    const pay = securityHeaders({ pathname: "/app/plan/pay/abc", nonce: "n", dev: false, https: true });
    expect(pay["Content-Security-Policy"]).toContain("frame-src https://checkout.razorpay.com");
    expect(pay["Content-Security-Policy"]).toContain("script-src 'self' 'nonce-n' 'strict-dynamic' https://checkout.razorpay.com");
    expect(pay["Content-Security-Policy"]).toContain("connect-src 'self' https://checkout.razorpay.com https://api.razorpay.com");
    expect(pay["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
    expect(pay["Permissions-Policy"]).toContain("payment=(self");
    expect(pay["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  });
  it("keeps the rest of the app locked down", () => {
    for (const path of ["/app/plan", "/app/orders", "/", "/sign-in"]) {
      const h = securityHeaders({ pathname: path, nonce: "n", dev: false, https: true });
      expect(h["Content-Security-Policy"], path).not.toContain("razorpay");
      expect(h["Content-Security-Policy"], path).not.toContain("frame-src");
      expect(h["Cross-Origin-Opener-Policy"], path).toBe("same-origin");
      expect(h["Permissions-Policy"], path).toContain("payment=()");
    }
    expect(isCheckoutPath("/app/plan/pay/1")).toBe(true);
    expect(isCheckoutPath("/app/plan")).toBe(false);
  });
});

describe("other headers", () => {
  it("blocks the camera except on the scan page", () => {
    expect(permissionsPolicyFor("/app")).toContain("camera=()");
    expect(permissionsPolicyFor("/scan")).toContain("camera=(self)");
    expect(permissionsPolicyFor("/hoteldeepali/scan")).toContain("camera=(self)");
  });
  it("sets the baseline set, and HSTS only over https", () => {
    const h = securityHeaders({ pathname: "/", nonce: "n", dev: false, https: true });
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Strict-Transport-Security"]).toContain("max-age=");
    expect(securityHeaders({ pathname: "/", nonce: "n", dev: false, https: false })["Strict-Transport-Security"]).toBeUndefined();
  });
  it("keeps secret links out of the Referer header", () => {
    expect(isNoReferrerPath("/accept/token")).toBe(true);
    expect(isNoReferrerPath("/t/qr-token")).toBe(true);
    expect(isNoReferrerPath("/app")).toBe(false);
  });
});
