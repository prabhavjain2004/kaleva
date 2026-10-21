import { describe, expect, it } from "vitest";
import {
  assertSafeIdentifier,
  deriveDbUrls,
  quoteLiteral,
  toDirectHost,
  toPooledHost,
} from "./urls";

const POOLED =
  "postgresql://admin:pw@ep-cool-123-pooler.ap-south-1.aws.neon.tech/neondb?sslmode=require";

describe("database urls", () => {
  it("derives direct and pooled hosts", () => {
    expect(new URL(toDirectHost(POOLED)).hostname).toBe("ep-cool-123.ap-south-1.aws.neon.tech");
    expect(new URL(toPooledHost(toDirectHost(POOLED))).hostname).toBe(
      "ep-cool-123-pooler.ap-south-1.aws.neon.tech",
    );
  });
  it("builds role urls from the project url and generated passwords", () => {
    const u = deriveDbUrls({
      NEON_DB: POOLED,
      KALEVA_APP_PASSWORD: "apppw",
      KALEVA_OWNER_PASSWORD: "ownerpw",
    });
    expect(new URL(u.app).username).toBe("kaleva_app");
    expect(new URL(u.app).hostname).toContain("-pooler");
    expect(new URL(u.appDirect).hostname).not.toContain("-pooler");
    expect(new URL(u.owner).username).toBe("kaleva_owner");
    expect(new URL(u.owner).hostname).not.toContain("-pooler");
    expect(new URL(u.admin ?? "").username).toBe("admin");
  });
  it("asks for role setup when passwords are missing", () => {
    expect(() => deriveDbUrls({ NEON_DB: POOLED })).toThrow(/db:setup/);
  });
  it("refuses unsafe identifiers and escapes literals", () => {
    expect(() => assertSafeIdentifier('x"; drop schema public; --')).toThrow();
    expect(assertSafeIdentifier("kt_abc_123")).toBe("kt_abc_123");
    expect(quoteLiteral("it's")).toBe("'it''s'");
  });
});
