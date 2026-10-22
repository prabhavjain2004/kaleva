import { describe, expect, it } from "vitest";
import { retryIfNeverStarted } from "./retry";

const lost = () => Object.assign(new Error("Failed query: begin"), { cause: new Error("Connection terminated unexpectedly") });

describe("retryIfNeverStarted", () => {
  it("retries when the connection was dead before the transaction began", async () => {
    let calls = 0;
    const result = await retryIfNeverStarted(async () => {
      calls++;
      if (calls === 1) throw lost();
      return "ok";
    });
    expect(result).toBe("ok");
    expect(calls).toBe(2);
  });
  it("never retries once the transaction has started", async () => {
    let calls = 0;
    await expect(
      retryIfNeverStarted(async (markStarted) => {
        calls++;
        markStarted();
        throw lost();
      }),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });
  it("does not retry other errors", async () => {
    let calls = 0;
    await expect(
      retryIfNeverStarted(async () => {
        calls++;
        throw new Error("duplicate key value violates unique constraint");
      }),
    ).rejects.toThrow(/duplicate/);
    expect(calls).toBe(1);
  });
  it("gives up after a few attempts", async () => {
    let calls = 0;
    await expect(
      retryIfNeverStarted(async () => {
        calls++;
        throw lost();
      }),
    ).rejects.toThrow();
    expect(calls).toBe(3);
  });
});
