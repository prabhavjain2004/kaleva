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
};

export type RateResult = { ok: boolean; remaining: number; retryAfterSec: number };

export interface RateLimiter {
  consume(rule: RateRule, key: string): Promise<RateResult>;
}

/** The rules used across the product. One place so the numbers are easy to review. */
export const RULES = {
  signInByIp: { name: "sign-in-ip", limit: 20, windowSec: 15 * 60 },
  signInByAccount: { name: "sign-in-account", limit: 8, windowSec: 15 * 60 },
  /** A manager's email and password typed at the till to approve a discount. Counted apart from sign-in so wrong tries here cannot lock the manager out. */
  approverByAccount: { name: "approver-account", limit: 8, windowSec: 15 * 60 },
  signUpByIp: { name: "sign-up-ip", limit: 10, windowSec: 60 * 60 },
  googleStartByIp: { name: "google-start-ip", limit: 20, windowSec: 15 * 60 },
  customerGoogleStartByIp: { name: "customer-google-start-ip", limit: 20, windowSec: 15 * 60 },
  passwordResetByIp: { name: "reset-ip", limit: 10, windowSec: 60 * 60 },
  passwordResetByAccount: { name: "reset-account", limit: 3, windowSec: 60 * 60 },
  verificationResend: { name: "verify-resend", limit: 5, windowSec: 60 * 60 },
  invitationAccept: { name: "invite-accept", limit: 20, windowSec: 60 * 60 },
  invitationSend: { name: "invite-send", limit: 30, windowSec: 60 * 60 },
  handleCheck: { name: "handle-check", limit: 60, windowSec: 60 },
  platformSignIn: { name: "platform-sign-in", limit: 5, windowSec: 15 * 60 },
  publicOrder: { name: "public-order", limit: 30, windowSec: 60 },
  publicRead: { name: "public-read", limit: 240, windowSec: 60 },
  sensitiveAction: { name: "sensitive", limit: 30, windowSec: 60 },
  upload: { name: "upload", limit: 40, windowSec: 60 },
  /** Menu pages read by the model. The day limit is per restaurant (about five uploads of ten pages). */
  menuReadByPerson: { name: "menu-read-person", limit: 12, windowSec: 60 },
  menuReadByRestaurant: { name: "menu-read-restaurant", limit: 60, windowSec: 24 * 60 * 60 },
  scan: { name: "scan", limit: 60, windowSec: 60 },
  /** API-key requests (sales feed, print bridge), counted by caller address so a key cannot be guessed at speed. */
  apiKey: { name: "api-key", limit: 120, windowSec: 60 },
} as const satisfies Record<string, RateRule>;

class MemoryLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  async consume(rule: RateRule, key: string): Promise<RateResult> {
    const now = Date.now();
    const windowMs = rule.windowSec * 1000;
    const k = `${rule.name}:${key}`;
    const recent = (this.hits.get(k) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= rule.limit) {
      this.hits.set(k, recent);
      const oldest = recent[0] ?? now;
      return {
        ok: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    }
    recent.push(now);
    this.hits.set(k, recent);
    if (this.hits.size > 50_000) this.hits.clear();
    return { ok: true, remaining: rule.limit - recent.length, retryAfterSec: 0 };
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

export function getRateLimiter(): RateLimiter {
  if (limiter) return limiter;
  const env = serverEnv();
  limiter =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
      ? new UpstashLimiter(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
      : memory;
  return limiter;
}

export function setRateLimiter(next: RateLimiter | undefined): void {
  limiter = next;
}

export function resetMemoryRateLimits(): void {
  memory.reset();
}

/**
 * Consumes one hit and throws a `rate_limited` AppError with a clear message when the rule is
 * exceeded. If the limiter itself fails the request is allowed (and the failure is logged) so a
 * Redis outage never takes sign-in down; the database-backed protections still apply.
 */
export async function enforceRateLimit(rule: RateRule, key: string): Promise<void> {
  let result: RateResult;
  try {
    result = await getRateLimiter().consume(rule, key);
  } catch (error) {
    logger.error("rate limiter unavailable", {
      rule: rule.name,
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  if (!result.ok) {
    throw new AppError("rate_limited", "Too many attempts. Try again in a few minutes.", {
      details: { retryAfterSec: result.retryAfterSec },
    });
  }
}
