import { describe, expect, it } from "vitest";
import { needsFullLoad } from "./razorpay-checkout";

describe("needsFullLoad", () => {
  const pay = "/app/plan/pay/0194f6a0-6f1c-7c3e-9a55-3b1f2a9c0d11";

  it("asks for a fresh load when the page was reached by a move inside the app", () => {
    expect(needsFullLoad("https://kaleva.nexgenfc.tech/app/plan", pay)).toBe(true);
    expect(needsFullLoad("http://localhost:3000/app/plan?confirming=1", pay)).toBe(true);
  });

  it("does not reload a page that was loaded afresh from its own address", () => {
    expect(needsFullLoad(`https://kaleva.nexgenfc.tech${pay}`, pay)).toBe(false);
    expect(needsFullLoad(`https://kaleva.nexgenfc.tech${pay}?x=1#top`, pay)).toBe(false);
  });

  it("never loops, and ignores what it cannot read", () => {
    expect(needsFullLoad(undefined, pay)).toBe(false);
    expect(needsFullLoad("", pay)).toBe(false);
  });
});
