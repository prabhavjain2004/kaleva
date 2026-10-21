import { describe, expect, it } from "vitest";
import { maskEmail, maskPhone, maskToken, redactText, redactValue } from "./redact";

describe("redaction", () => {
  it("masks phones, keeping the last four digits", () => {
    expect(maskPhone("+91 98765 43210")).toMatch(/3210$/);
    expect(maskPhone("+91 98765 43210")).not.toContain("9876");
    expect(maskPhone("12")).toBe("••••");
  });
  it("masks emails and tokens", () => {
    expect(maskEmail("owner@hotel.in")).toBe("o•••@hotel.in");
    expect(maskToken("abcdef123456")).toBe("abcd••••");
  });
  it("finds phones and emails inside free text", () => {
    const out = redactText("Call 9876543210 or write to a@b.com");
    expect(out).not.toContain("9876543210");
    expect(out).not.toContain("a@b.com");
  });
  it("redacts by key name, deeply", () => {
    const out = redactValue({
      customer: { phone: "9876543210", email: "x@y.com", name: "Arjun" },
      session: { token: "supersecrettoken", password: "hunter2hunter2" },
      list: [{ authorization: "Bearer abcdefghijkl" }],
    }) as { customer: { name: string } };
    const json = JSON.stringify(out);
    expect(json).not.toContain("9876543210");
    expect(json).not.toContain("supersecrettoken");
    expect(json).not.toContain("hunter2");
    expect(json).not.toContain("Bearer abcdefghijkl");
    expect(out.customer.name).toBe("Arjun");
  });
});
