import { describe, expect, it } from "vitest";
import { displayNameFrom, phoneOnlySchema } from "./phone";

describe("displayNameFrom (the name shown to the table after Google sign-in)", () => {
  it("uses the Google name as it is", () => {
    expect(displayNameFrom("Asha Rao", "asha@example.com")).toBe("Asha Rao");
  });

  it("removes markup and control characters and tidies the spaces", () => {
    expect(displayNameFrom("  Asha   <b>Rao</b>\u0000 ", "asha@example.com")).toBe("Asha bRao/b");
  });

  it("keeps it within 40 characters", () => {
    const name = displayNameFrom("A".repeat(80), "a@example.com");
    expect(name).toHaveLength(40);
  });

  it("falls back to the start of the email address, then to Guest", () => {
    expect(displayNameFrom("", "asha.rao@example.com")).toBe("asha.rao");
    expect(displayNameFrom("<>", "x@example.com")).toBe("Guest");
    expect(displayNameFrom("", "")).toBe("Guest");
  });
});

describe("phoneOnlySchema (the one thing asked after Google sign-in)", () => {
  it("accepts what people type and stores +91 and ten digits", () => {
    for (const typed of ["98765 43210", "+91 98765-43210", "09876543210"]) {
      expect(phoneOnlySchema.parse({ phone: typed }).phone).toBe("+919876543210");
    }
  });

  it("ignores a name sent along with it, since the name comes from Google", () => {
    expect(phoneOnlySchema.parse({ name: "Someone Else", phone: "98765 43210" })).toEqual({
      phone: "+919876543210",
    });
  });

  it("refuses anything that is not a ten-digit Indian mobile number", () => {
    for (const bad of ["", "12345", "5876543210", "98765432101", "abcdefghij"]) {
      expect(phoneOnlySchema.safeParse({ phone: bad }).success, bad).toBe(false);
    }
  });
});
