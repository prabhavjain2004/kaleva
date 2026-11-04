import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env: { UPSTASH_REDIS_REST_URL?: string; UPSTASH_REDIS_REST_TOKEN?: string } = {};
const logged = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock("./env", () => ({ serverEnv: () => env }));
vi.mock("./observability/logger", () => ({ logger: { error: logged.error, info: vi.fn(), warn: vi.fn() } }));

import {
  createMemoryRateLimiter,
  enforceRateLimit,
  getRateLimiter,
  RULES,
  resetMemoryRateLimits,
  setRateLimiter,
  type RateLimiter,
  type RateRule,
} from "./ratelimit";

/** A limiter that is down, as Redis is during an outage. */
const broken: RateLimiter = {
  consume: async () => {
    throw new Error("redis unreachable");
  },
};

describe("when the limiter itself fails (issue #10)", () => {
  beforeEach(() => setRateLimiter(broken));
  afterEach(() => {
    setRateLimiter(undefined);
    vi.unstubAllEnvs();
  });

  it("refuses sign-in, platform sign-in and password reset in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const rule of [RULES.signInByIp, RULES.signInByAccount, RULES.platformSignIn, RULES.passwordResetByIp, RULES.passwordResetByAccount]) {
      await expect(enforceRateLimit(rule, "k")).rejects.toMatchObject({ code: "unavailable" });
    }
  });

  it("lets a low-risk public read through in production, and logs it", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(enforceRateLimit(RULES.publicRead, "k")).resolves.toBeUndefined();
    expect(logged.error).toHaveBeenCalledWith("rate limiter unavailable", expect.objectContaining({ rule: "public-read", failClosed: false }));
  });

  it("still lets sign-in through outside production, so development works with no Redis", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await expect(enforceRateLimit(RULES.signInByIp, "k")).resolves.toBeUndefined();
  });

  it("marks every credential and recovery rule as failing closed", () => {
    for (const rule of [
      RULES.signInByIp,
      RULES.signInByAccount,
      RULES.approverByAccount,
      RULES.signUpByIp,
      RULES.passwordResetByIp,
      RULES.passwordResetByAccount,
      RULES.verificationResend,
      RULES.platformSignIn,
    ] as RateRule[]) {
      expect(rule.failClosed, rule.name).toBe(true);
    }
    expect((RULES.publicRead as RateRule).failClosed).toBeUndefined();
  });
});

describe("the memory fallback", () => {
  beforeEach(() => {
    setRateLimiter(undefined);
    resetMemoryRateLimits();
    logged.error.mockClear();
    delete env.UPSTASH_REDIS_REST_URL;
    delete env.UPSTASH_REDIS_REST_TOKEN;
  });
  afterEach(() => {
    setRateLimiter(undefined);
    vi.unstubAllEnvs();
  });

  it("logs an error once in production when Upstash is not configured", () => {
    vi.stubEnv("NODE_ENV", "production");
    getRateLimiter();
    setRateLimiter(undefined);
    getRateLimiter();
    const warnings = logged.error.mock.calls.filter(([m]) => String(m).includes("per-process memory"));
    expect(warnings).toHaveLength(1);
  });

  it("stays quiet outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    getRateLimiter();
    expect(logged.error).not.toHaveBeenCalled();
  });
});

describe("MemoryLimiter growth", () => {
  const rule: RateRule = { name: "grow", limit: 2, windowSec: 60 };

  afterEach(() => vi.useRealTimers());

  it("drops keys whose window has passed instead of keeping them forever", async () => {
    vi.useFakeTimers();
    const limiter = createMemoryRateLimiter();
    for (let i = 0; i < 50_001; i++) await limiter.consume(rule, `ip-${i}`);
    vi.advanceTimersByTime(61_000);
    await limiter.consume(rule, "fresh");
    expect(limiter.size()).toBeLessThan(10);
  });

  it("never exceeds the cap, and a flood of new addresses does not reset one that keeps being limited", async () => {
    const limiter = createMemoryRateLimiter();
    await limiter.consume(rule, "attacker");
    await limiter.consume(rule, "attacker");
    for (let i = 0; i < 50_100; i++) {
      await limiter.consume(rule, `ip-${i}`);
      // The attacker keeps trying, so it stays among the most recently used keys.
      if (i % 1000 === 0) await limiter.consume(rule, "attacker");
    }
    expect(limiter.size()).toBeLessThanOrEqual(50_000);
    const again = await limiter.consume(rule, "attacker");
    expect(again.ok).toBe(false);
  });
});
