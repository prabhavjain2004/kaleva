import { describe, expect, it } from "vitest";
import { signValue, verifyValue } from "./signed";

const secret = "s".repeat(40);

describe("signed values", () => {
  it("round-trips a payload until it expires", () => {
    const v = signValue({ t: "table-1" }, secret, "table", 60_000);
    expect(verifyValue<{ t: string }>(v, secret, "table")?.t).toBe("table-1");
    expect(verifyValue(v, secret, "table", Date.now() + 61_000)).toBeNull();
  });
  it("rejects a changed payload, a wrong secret and a wrong purpose", () => {
    const v = signValue({ t: "a" }, secret, "table", 60_000);
    const [, sig] = v.split(".");
    const forged = `${Buffer.from(JSON.stringify({ t: "b", exp: Date.now() + 60_000 })).toString("base64url")}.${sig}`;
    expect(verifyValue(forged, secret, "table")).toBeNull();
    expect(verifyValue(v, "x".repeat(40), "table")).toBeNull();
    expect(verifyValue(v, secret, "other")).toBeNull();
  });
  it("rejects rubbish", () => {
    for (const bad of [undefined, null, "", "a", "a.b.c", ".", "x".repeat(3000)]) {
      expect(verifyValue(bad as string, secret, "table")).toBeNull();
    }
  });
});
