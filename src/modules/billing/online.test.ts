import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { signValue } from "@/lib/signed";
import { readPayToken } from "./online";

/** Pay links are signed with their own secret, never the data-encryption key (issue #61). */
const PAYLINK_SECRET = "p".repeat(40);
const DATA_KEY = "d".repeat(40);

const claim = () => ({
  billId: randomUUID(),
  branchId: randomUUID(),
  organizationId: randomUUID(),
  totalPaise: 12_300,
});

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "postgres://user:pass@localhost:5432/test");
  vi.stubEnv("PAYLINK_SIGNING_SECRET", PAYLINK_SECRET);
  vi.stubEnv("DATA_ENCRYPTION_KEY", DATA_KEY);
  resetEnvCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("pay-link token", () => {
  it("is accepted when it was signed with the pay-link secret", () => {
    const payload = claim();
    const token = signValue(payload, PAYLINK_SECRET, "pay-link", 60_000);
    expect(readPayToken(token)).toMatchObject(payload);
  });

  it("is rejected when it was signed with the data-encryption key", () => {
    const token = signValue(claim(), DATA_KEY, "pay-link", 60_000);
    expect(readPayToken(token)).toBeNull();
  });

  it("is rejected when it was signed for another purpose", () => {
    const token = signValue(claim(), PAYLINK_SECRET, "receipt", 60_000);
    expect(readPayToken(token)).toBeNull();
  });

  it("is rejected when it does not say which bill total it was made for", () => {
    const { totalPaise: _total, ...old } = claim();
    const token = signValue(old, PAYLINK_SECRET, "pay-link", 60_000);
    expect(readPayToken(token)).toBeNull();
  });

  it("is rejected once it has expired", () => {
    const token = signValue(claim(), PAYLINK_SECRET, "pay-link", -1);
    expect(readPayToken(token)).toBeNull();
  });

  it("cannot be checked at all without the pay-link secret, even if the data key is set", () => {
    vi.stubEnv("PAYLINK_SIGNING_SECRET", "");
    resetEnvCache();
    const token = signValue(claim(), DATA_KEY, "pay-link", 60_000);
    expect(() => readPayToken(token)).toThrow(/PAYLINK_SIGNING_SECRET/);
  });
});
