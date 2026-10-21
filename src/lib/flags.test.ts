import { describe, expect, it } from "vitest";
import { devUiEnabled } from "./flags";

describe("devUiEnabled", () => {
  it("is open in local development", () => {
    expect(devUiEnabled({ NODE_ENV: "development" })).toBe(true);
  });
  it("is open on the dev preview deployment", () => {
    expect(devUiEnabled({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toBe(true);
  });
  it("is closed in production, even if asked", () => {
    expect(devUiEnabled({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBe(false);
    expect(
      devUiEnabled({ NODE_ENV: "production", VERCEL_ENV: "production", ENABLE_DEV_UI: "1" }),
    ).toBe(false);
  });
  it("is closed for a plain production build unless explicitly enabled", () => {
    expect(devUiEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(devUiEnabled({ NODE_ENV: "production", ENABLE_DEV_UI: "1" })).toBe(true);
  });
});
