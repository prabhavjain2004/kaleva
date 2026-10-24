import { CUSTOMER_AUTH_PATH, customerSignInEnabled, getCustomerAuth } from "@/modules/identity";
import { registerOperation } from "@/lib/http/pipeline";

/**
 * The customer realm's Better Auth handler, narrowed to the one address Google sends the browser back to after "Continue with
 * Google" at a table. Starting a sign-in goes through our own Server Action, which adds the rate limit. Everything else Better
 * Auth could serve answers 404.
 */
registerOperation({ name: "route:customerAuth.callback", kind: "route", tenantScoped: false });

const CALLBACK = new RegExp(`^${CUSTOMER_AUTH_PATH}/callback/google$`);

export async function GET(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (!CALLBACK.test(pathname) || !customerSignInEnabled()) {
    return new Response("Not found", { status: 404 });
  }
  return getCustomerAuth().handler(request);
}
