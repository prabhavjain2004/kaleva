import { describe, expect, it } from "vitest";
import { MAX_TOKEN, nextTokenAfter, pickFreeToken, TOKEN_HOLDING_STATUSES, tokenText } from "./token";
import { counterStatusWord } from "./status";

describe("counter tokens", () => {
  it("never go past three digits", () => {
    expect(MAX_TOKEN).toBe(999);
    expect(tokenText(MAX_TOKEN).length).toBeLessThanOrEqual(3);
  });

  it("start at 1 and count up each day", () => {
    expect(nextTokenAfter(0)).toBe(1);
    expect(nextTokenAfter(1)).toBe(2);
    expect(nextTokenAfter(41)).toBe(42);
  });

  it("go back to 1 after the highest", () => {
    expect(nextTokenAfter(998)).toBe(999);
    expect(nextTokenAfter(999)).toBe(1);
  });

  it("are read as plain numbers, not padded", () => {
    expect(tokenText(7)).toBe("7");
    expect(tokenText(42)).toBe("42");
  });

  it("skip a token that is still being made or waiting to be collected", () => {
    expect(pickFreeToken(0, new Set())).toBe(1);
    expect(pickFreeToken(0, new Set([1, 2]))).toBe(3);
    expect(pickFreeToken(5, new Set([6]))).toBe(7);
  });

  it("wrap around and skip held tokens at the end of the range", () => {
    expect(pickFreeToken(999, new Set())).toBe(1);
    expect(pickFreeToken(998, new Set([999, 1, 2]))).toBe(3);
  });

  it("report that none is free only when all of them are held", () => {
    const all = new Set(Array.from({ length: MAX_TOKEN }, (_, i) => i + 1));
    expect(pickFreeToken(10, all)).toBeNull();
    all.delete(500);
    expect(pickFreeToken(10, all)).toBe(500);
  });

  it("are held by orders that are not yet handed over, and freed by the rest", () => {
    expect([...TOKEN_HOLDING_STATUSES]).toEqual(["pending_confirmation", "confirmed", "in_preparation", "ready"]);
    for (const freed of ["served", "settled", "rejected", "cancelled"]) {
      expect((TOKEN_HOLDING_STATUSES as readonly string[]).includes(freed)).toBe(false);
    }
  });
});

describe("what a counter guest sees", () => {
  it("has two steps and then collected", () => {
    for (const status of ["pending_confirmation", "confirmed", "in_preparation"]) {
      expect(counterStatusWord(status)).toBe("Being made");
    }
    expect(counterStatusWord("ready")).toBe("Ready");
    expect(counterStatusWord("served")).toBe("Collected");
    expect(counterStatusWord("settled")).toBe("Collected");
  });
});
