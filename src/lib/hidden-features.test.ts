import { describe, expect, it } from "vitest";
import { isHiddenPath } from "./hidden-features";

describe("isHiddenPath", () => {
  it("leaves every screen alone while nothing is switched off", () => {
    for (const p of ["/app/settings", "/app/settings/billing", "/app/settings/subscription", "/app/switch", "/app/inventory", "/app/purchases/abc", "/app/expenses", "/app/guests/1", "/app/inventoryx", "/app/tables/print", "/app/dashboard"]) {
      expect(isHiddenPath(p), p).toBe(false);
    }
  });
});
