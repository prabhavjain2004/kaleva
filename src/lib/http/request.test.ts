import { describe, expect, it } from "vitest";
import { AppError } from "../errors";
import { assertSameOrigin, clientIp } from "./request";

const APP = "https://kaleva.example";
const req = (method: string, headers: Record<string, string> = {}) =>
  new Request("https://kaleva.example/api/x", { method, headers });

describe("origin check (Tech_1.1.4)", () => {
  it("lets reads through", () => {
    expect(() => assertSameOrigin(req("GET", { origin: "https://evil.example" }), APP)).not.toThrow();
  });
  it("accepts a mutating request from the same origin", () => {
    expect(() => assertSameOrigin(req("POST", { origin: APP }), APP)).not.toThrow();
  });
  it("refuses a mutating request from another origin", () => {
    expect(() => assertSameOrigin(req("POST", { origin: "https://evil.example" }), APP)).toThrow(AppError);
    expect(() => assertSameOrigin(req("DELETE", { origin: "https://kaleva.example.evil.test" }), APP)).toThrow(AppError);
  });
  it("refuses a cross-site browser request that sent no origin", () => {
    expect(() => assertSameOrigin(req("POST", { "sec-fetch-site": "cross-site" }), APP)).toThrow(AppError);
    expect(() => assertSameOrigin(req("POST", { "sec-fetch-site": "same-origin" }), APP)).not.toThrow();
  });
});

describe("client address", () => {
  it("prefers the hosting platform header and takes only the first value", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.5", "x-forwarded-for": "6.6.6.6" }))).toBe("203.0.113.5");
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers())).toBeNull();
  });
});
