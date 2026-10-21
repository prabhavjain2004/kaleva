import { describe, expect, it } from "vitest";
import { decrypt, encrypt, hashToken, lookupHash, randomToken, safeEqual } from "./crypto";
import { base32Decode, base32Encode, generateTotpSecret, totpCode, verifyTotp } from "./totp";

const KEY = "k".repeat(48);

describe("crypto", () => {
  it("round-trips encrypted text and never repeats a ciphertext", () => {
    const a = encrypt("+919876543210", KEY, "phone");
    const b = encrypt("+919876543210", KEY, "phone");
    expect(a).not.toBe(b);
    expect(a).not.toContain("9876");
    expect(decrypt(a, KEY, "phone")).toBe("+919876543210");
  });
  it("rejects a tampered ciphertext and a wrong purpose", () => {
    const a = encrypt("secret", KEY, "phone");
    const parts = a.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."), KEY, "phone")).toThrow();
    expect(() => decrypt(a, KEY, "qr")).toThrow();
  });
  it("refuses a missing or short key", () => {
    expect(() => encrypt("x", undefined)).toThrow(/DATA_ENCRYPTION_KEY/);
    expect(() => encrypt("x", "short")).toThrow();
  });
  it("hashes tokens and matches in constant time", () => {
    const t = randomToken();
    expect(t.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t)).toHaveLength(64);
    expect(safeEqual(hashToken(t), hashToken(t))).toBe(true);
    expect(safeEqual(hashToken(t), hashToken(randomToken()))).toBe(false);
  });
  it("makes stable keyed lookups", () => {
    expect(lookupHash("a", KEY, "phone")).toBe(lookupHash("a", KEY, "phone"));
    expect(lookupHash("a", KEY, "phone")).not.toBe(lookupHash("a", KEY, "email"));
  });
});

describe("totp", () => {
  // RFC 6238 appendix B test vector (SHA-1), secret "12345678901234567890", time 59 s -> 94287082 (8 digits).
  const rfcSecret = base32Encode(Buffer.from("12345678901234567890"));
  it("matches the RFC 6238 vector (last six digits)", () => {
    expect(totpCode(rfcSecret, 59_000)).toBe("287082");
    expect(totpCode(rfcSecret, 1_111_111_109_000)).toBe("081804");
  });
  it("round-trips base32", () => {
    const s = generateTotpSecret();
    expect(base32Encode(base32Decode(s))).toBe(s);
  });
  it("accepts one step of drift and reports the step, rejects others", () => {
    const s = generateTotpSecret();
    const now = 1_700_000_000_000;
    const code = totpCode(s, now);
    expect(verifyTotp(s, code, now).ok).toBe(true);
    expect(verifyTotp(s, code, now + 30_000).ok).toBe(true);
    expect(verifyTotp(s, code, now + 90_000).ok).toBe(false);
    expect(verifyTotp(s, "12345", now).ok).toBe(false);
  });
});
