import { describe, expect, it } from "vitest";
import { UnsafeUrlError, assertWebhookUrl, isPublicAddress } from "./ssrf";

describe("safe outbound addresses (Tech_9.6.1)", () => {
  it("knows public and private IPv4 addresses", () => {
    for (const ok of ["8.8.8.8", "1.1.1.1", "52.1.2.3", "100.63.255.255", "172.15.0.1", "172.32.0.1"]) {
      expect(isPublicAddress(ok), ok).toBe(true);
    }
    for (const bad of [
      "0.0.0.0",
      "10.0.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "100.64.0.1",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
      "192.0.0.1",
    ]) {
      expect(isPublicAddress(bad), bad).toBe(false);
    }
  });
  it("knows private IPv6 and mapped addresses", () => {
    expect(isPublicAddress("2606:4700:4700::1111")).toBe(true);
    for (const bad of ["::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.1.2.3", "2001:db8::1"]) {
      expect(isPublicAddress(bad), bad).toBe(false);
    }
    expect(isPublicAddress("::ffff:8.8.8.8")).toBe(true);
  });
  it("refuses anything that is not an address", () => {
    expect(isPublicAddress("example.com")).toBe(false);
    expect(isPublicAddress("")).toBe(false);
  });
  it("accepts a plain https address", () => {
    expect(assertWebhookUrl("https://hooks.example.com/kaleva?x=1").hostname).toBe("hooks.example.com");
    expect(assertWebhookUrl("https://example.com:443/a").port).toBe("");
  });
  it("refuses everything that could reach inside the network", () => {
    for (const bad of [
      "http://example.com/hook",
      "https://localhost/hook",
      "https://foo.localhost/hook",
      "https://127.0.0.1/hook",
      "https://[::1]/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.5/hook",
      "https://user:pass@example.com/hook",
      "https://example.com:8443/hook",
      "https://intranet/hook",
      "https://printer.local/hook",
      "https://db.internal/hook",
      "ftp://example.com/hook",
      "not a url",
      "",
    ]) {
      expect(() => assertWebhookUrl(bad), bad).toThrow(UnsafeUrlError);
    }
  });
});
