import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "../env";
import { getEmailProvider, setEmailProvider } from "./index";

const KEYS = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "RESEND_API_KEY", "EMAIL_FROM"] as const;

describe("email provider selection", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    resetEnvCache();
    setEmailProvider(undefined);
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    resetEnvCache();
    setEmailProvider(undefined);
  });

  it("writes to a folder when nothing is configured", () => {
    expect(getEmailProvider().name).toBe("file");
  });

  it("uses Resend when only a Resend key is set", () => {
    process.env.RESEND_API_KEY = "re_test";
    expect(getEmailProvider().name).toBe("resend");
  });

  it("uses SMTP when a user and password are set, ahead of Resend", () => {
    process.env.SMTP_USER = "someone@example.com";
    process.env.SMTP_PASS = "abcd efgh ijkl mnop";
    process.env.RESEND_API_KEY = "re_test";
    expect(getEmailProvider().name).toBe("smtp");
  });

  it("treats blank SMTP slots as unset", () => {
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "";
    process.env.SMTP_USER = "";
    process.env.SMTP_PASS = "";
    expect(getEmailProvider().name).toBe("file");
  });

  it("refuses a user without a password", () => {
    process.env.SMTP_USER = "someone@example.com";
    expect(() => getEmailProvider()).toThrow(/SMTP_PASS/);
  });
});
