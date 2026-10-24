import { getAuth, googleSignInEnabled } from "@/modules/identity";
import { registerOperation } from "@/lib/http/pipeline";

/**
 * Better Auth's HTTP handler, narrowed to the links that people open from outside the app: the two in an
 * email (confirming an address, choosing a new password) and the one Google sends the browser back to after
 * "Continue with Google". Sign-in, sign-up and reset requests go through our own Server Actions, which add
 * rate limits and never reveal whether an address has an account. Everything else Better Auth could serve
 * answers 404.
 */
registerOperation({ name: "route:auth.emailLinks", kind: "route", tenantScoped: false });

const ALLOWED = [
  /^\/api\/auth\/verify-email$/,
  /^\/api\/auth\/reset-password\/[^/]+$/,
  /^\/api\/auth\/callback\/google$/,
];

export async function GET(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (!ALLOWED.some((re) => re.test(pathname))) return new Response("Not found", { status: 404 });
  // Without Google configured there is nothing to come back from.
  if (pathname === "/api/auth/callback/google" && !googleSignInEnabled()) {
    return new Response("Not found", { status: 404 });
  }
  return getAuth().handler(request);
}
