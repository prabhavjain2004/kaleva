import { serverEnv } from "./env";
import { AppError } from "./errors";
import { logger } from "./observability/logger";

/**
 * Rate limiting behind an interface (Tech_1.8.1). Upstash is used when its keys are present; without
 * them an in-memory sliding window is used, which is correct for a single server process and good
 * enough to run the whole product with no account. Keys never contain raw personal data: callers
 * pass an already-hashed or non-identifying key part when needed.
 */
export type RateRule = {
  /** Name of the protected action, used in the key and in logs. */
  name: string;
  limit: number;
  windowSec: number;
  /**
   * When true, a limiter that cannot be reached refuses the request in production instead of allowing it. Set on rules that
   * guard credentials and account recovery, where no limit at all is worse than a short outage. Low-risk public reads leave
   * it off and fail open.
   */
  failClosed?: boolean;
};

export type RateResult = { ok: boolean; remaining: number; retryAfterSec: number };

export interface RateLimiter {
  consume(rule: RateRule, key: string): Promise<RateResult>;
}

/** The rules used across the product. One place so the numbers are easy to review. */
export const RULES = {
  signInByIp: { name: "sign-in-ip", limit: 20, windowSec: 15 * 60, failClosed: true },
  signInByAccount: { name: "sign-in-account", limit: 8, windowSec: 15 * 60, failClosed: true },
  /** A manager's email and password typed at the till to approve a discount. Counted apart from sign-in so wrong tries here cannot lock the manager out. */
  approverByAccount: { name: "approver-account", limit: 8, windowSec: 15 * 60, failClosed: true },
  signUpByIp: { name: "sign-up-ip", limit: 10, windowSec: 60 * 60, failClosed: true },
  googleStartByIp: { name: "google-start-ip", limit: 20, windowSec: 15 * 60, failClosed: true },
  customerGoogleStartByIp: { name: "customer-google-start-ip", limit: 20, windowSec: 15 * 60, failClosed: true },
  passwordResetByIp: { name: "reset-ip", limit: 10, windowSec: 60 * 60, failClosed: true },
  passwordResetByAccount: { name: "reset-account", limit: 3, windowSec: 60 * 60, failClosed: true },
  verificationResend: { name: "verify-resend", limit: 5, windowSec: 60 * 60, failClosed: true },
  invitationAccept: { name: "invite-accept", limit: 20, windowSec: 60 * 60, failClosed: true },
  invitationSend: { name: "invite-send", limit: 30, windowSec: 60 * 60 },
  handleCheck: { name: "handle-check", limit: 60, windowSec: 60 },
  platformSignIn: { name: "platform-sign-in", limit: 5, windowSec: 15 * 60, failClosed: true },
  publicOrder: { name: "public-order", limit: 30, windowSec: 60 },
  publicRead: { name: "public-read", limit: 240, windowSec: 60 },
  sensitiveAction: { name: "sensitive", limit: 30, windowSec: 60 },
  upload: { name: "upload", limit: 40, windowSec: 60 },
  /** Menu pages read by the model. The day limit is per restaurant (about five uploads of ten pages). */
  menuReadByPerson: { name: "menu-read-person", limit: 12, windowSec: 60 },
  menuReadByRestaurant: { name: "menu-read-restaurant", limit: 60, windowSec: 24 * 60 * 60 },
  scan: { name: "scan", limit: 60, windowSec: 60 },
} as const satisfies Record<string, RateRule>;

/** Most distinct keys the memory limiter holds. Beyond this the oldest are dropped, never everyone at once. */
const MEMORY_MAX_KEYS = 50_000;

class MemoryLimiter implements RateLimiter {
  private hits = new Map<string, { times: number[]; windowMs: number }>();
  async consume(rule: RateRule, key: string): Promise<RateResult> {
    const now = Date.now();
    const windowMs = rule.windowSec * 1000;
    const k = `${rule.name}:${key}`;
    const recent = (this.hits.get(k)?.times ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= rule.limit) {
      // A key that keeps being refused is the last one to forget: move it to the most recently used end.
      this.hits.delete(k);
      this.hits.set(k, { times: recent, windowMs });
      const oldest = recent[0] ?? now;
      return {
        ok: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    }
    recent.push(now);
    // Re-insert so the Map keeps keys in order of last use, which makes the oldest the first to evict.
    this.hits.delete(k);
    this.hits.set(k, { times: recent, windowMs });
    if (this.hits.size > MEMORY_MAX_KEYS) this.prune(now);
    return { ok: true, remaining: rule.limit - recent.length, retryAfterSec: 0 };
  }
  /** Drops every key whose window has passed, then the least recently used keys if it is still over the cap. */
  private prune(now: number): void {
    for (const [k, entry] of this.hits) {
      const last = entry.times[entry.times.length - 1];
      if (last === undefined || now - last >= entry.windowMs) this.hits.delete(k);
    }
    for (const k of this.hits.keys()) {
      if (this.hits.size <= MEMORY_MAX_KEYS) break;
      this.hits.delete(k);
    }
  }
  size(): number {
    return this.hits.size;
  }
  reset(): void {
    this.hits.clear();
  }
}

class UpstashLimiter implements RateLimiter {
  private limiters = new Map<string, import("@upstash/ratelimit").Ratelimit>();
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}
  async consume(rule: RateRule, key: string): Promise<RateResult> {
    let rl = this.limiters.get(rule.name);
    if (!rl) {
      const [{ Ratelimit }, { Redis }] = await Promise.all([
        import("@upstash/ratelimit"),
        import("@upstash/redis"),
      ]);
      rl = new Ratelimit({
        redis: new Redis({ url: this.url, token: this.token }),
        limiter: Ratelimit.slidingWindow(rule.limit, `${rule.windowSec} s`),
        prefix: `kaleva:${rule.name}`,
      });
      this.limiters.set(rule.name, rl);
    }
    const r = await rl.limit(key);
    return {
      ok: r.success,
      remaining: r.remaining,
      retryAfterSec: r.success ? 0 : Math.max(1, Math.ceil((r.reset - Date.now()) / 1000)),
    };
  }
}

const memory = new MemoryLimiter();
let limiter: RateLimiter | undefined;
let warnedMemoryFallback = false;

function inProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getRateLimiter(): RateLimiter {
  if (limiter) return limiter;
  const env = serverEnv();
  limiter =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
      ? new UpstashLimiter(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
      : memory;
  if (limiter === memory && inProduction() && !warnedMemoryFallback) {
    // Each serverless instance counts on its own, so a limit of 5 can become 5 per instance. Say so loudly, once.
    warnedMemoryFallback = true;
    logger.error(
      "rate limiting is using per-process memory: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not set, so limits are not shared across instances",
    );
  }
  return limiter;
}

export function setRateLimiter(next: RateLimiter | undefined): void {
  limiter = next;
}

export function resetMemoryRateLimits(): void {
  memory.reset();
  warnedMemoryFallback = false;
}

/** For tests: a fresh in-memory limiter, so its pruning can be checked without touching the shared one. */
export function createMemoryRateLimiter(): RateLimiter & { size(): number } {
  return new MemoryLimiter();
}

/**
 * Consumes one hit and throws a `rate_limited` AppError with a clear message when the rule is exceeded.
 * If the limiter itself fails, a rule marked `failClosed` refuses the request in production (an `unavailable` error), because
 * letting sign-in or password reset through with no limit at all is worse than a short outage. Every other rule allows the
 * request and logs the failure, so a Redis outage never takes the public pages down.
 */
export async function enforceRateLimit(rule: RateRule, key: string): Promise<void> {
  let result: RateResult;
  try {
    result = await getRateLimiter().consume(rule, key);
  } catch (error) {
    const closed = rule.failClosed === true && inProduction();
    logger.error("rate limiter unavailable", {
      rule: rule.name,
      failClosed: closed,
      error: error instanceof Error ? error.message : String(error),
    });
    if (closed) throw new AppError("unavailable", "This is not available right now. Please try again in a few minutes.");
    return;
  }
  if (!result.ok) {
    throw new AppError("rate_limited", "Too many attempts. Try again in a few minutes.", {
      details: { retryAfterSec: result.retryAfterSec },
    });
  }
}
