import { describe, expect, it } from "vitest";
import { isHiddenPath } from "./hidden-features";

describe("isHiddenPath", () => {
  it("hides the switched-off screens and what sits under them", () => {
    for (const p of ["/app/inventory", "/app/inventory/recipes", "/app/purchases/abc", "/app/expenses", "/app/guests/1", "/app/settings/printers", "/app/settings/integrations", "/app/print/job1", "/api/print/queue"]) {
      expect(isHiddenPath(p), p).toBe(true);
    }
  });
  it("leaves everything else alone", () => {
    for (const p of ["/app/settings", "/app/settings/billing", "/app/settings/subscription", "/app/settings/subscription/sandbox/payment/1", "/app/switch", "/app/inventoryx", "/app/tables/print", "/app/dashboard"]) {
      expect(isHiddenPath(p), p).toBe(false);
    }
  });
});
