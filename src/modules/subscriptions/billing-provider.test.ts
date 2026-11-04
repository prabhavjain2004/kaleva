import { afterEach, describe, expect, it, vi } from "vitest";
import { GenericBillingProvider } from "./billing-provider";

/**
 * Issue #9: no plan may be bought, and so none activated, while no real payment provider is connected. The generic provider
 * is sandbox-only, so in production it must report that checkout is not available.
 */
describe("GenericBillingProvider.checkoutAvailable", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is not available in production, even with the dev switch and a webhook secret set", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("ENABLE_DEV_UI", "1");
    vi.stubEnv("BILLING_WEBHOOK_SECRET", "test-billing-webhook-secret-0123456789abcdef");
    expect(new GenericBillingProvider().checkoutAvailable()).toBe(false);
  });

  it("is not available in a local production build unless the dev switch is on", () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ENABLE_DEV_UI", "");
    vi.stubEnv("BILLING_WEBHOOK_SECRET", "test-billing-webhook-secret-0123456789abcdef");
    expect(new GenericBillingProvider().checkoutAvailable()).toBe(false);
  });
});
