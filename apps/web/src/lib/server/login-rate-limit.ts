import { createHmac } from "node:crypto";
import { isIP } from "node:net";

interface LoginAttemptBucket {
  attempts: number;
  expiresAt: number;
}

interface LoginRateLimiterOptions {
  maxAttempts?: number;
  windowMs?: number;
  maxBuckets?: number;
  now?: () => number;
}

export interface LoginRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_BUCKETS = 1024;

export class LoginRateLimiter {
  private readonly buckets = new Map<string, LoginAttemptBucket>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;
  private readonly now: () => number;

  constructor({
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    windowMs = DEFAULT_WINDOW_MS,
    maxBuckets = DEFAULT_MAX_BUCKETS,
    now = Date.now,
  }: LoginRateLimiterOptions = {}) {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      throw new Error("Login attempt limit must be a positive integer");
    }
    if (!Number.isInteger(windowMs) || windowMs < 1) {
      throw new Error("Login rate-limit window must be a positive integer");
    }
    if (!Number.isInteger(maxBuckets) || maxBuckets < 1) {
      throw new Error("Login rate-limit bucket limit must be a positive integer");
    }

    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.maxBuckets = maxBuckets;
    this.now = now;
  }

  get bucketCount(): number {
    return this.buckets.size;
  }

  consume(key: string): LoginRateLimitResult {
    const now = this.now();
    this.removeExpiredBuckets(now);

    const existing = this.buckets.get(key);
    if (existing) {
      if (existing.attempts >= this.maxAttempts) {
        return {
          allowed: false,
          retryAfterSeconds: this.retryAfter(existing.expiresAt, now),
        };
      }

      existing.attempts += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (this.buckets.size >= this.maxBuckets) {
      const earliestExpiry = Math.min(
        ...Array.from(this.buckets.values(), (bucket) => bucket.expiresAt),
      );
      return {
        allowed: false,
        retryAfterSeconds: this.retryAfter(earliestExpiry, now),
      };
    }

    this.buckets.set(key, {
      attempts: 1,
      expiresAt: now + this.windowMs,
    });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private removeExpiredBuckets(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.expiresAt <= now) {
        this.buckets.delete(key);
      }
    }
  }

  private retryAfter(expiresAt: number, now: number): number {
    return Math.max(1, Math.ceil((expiresAt - now) / 1000));
  }
}

function getTrustedClientIp(request: Request): string | undefined {
  const value = request.headers.get("x-real-ip")?.trim();
  if (!value || value.length > 45 || value.includes(",")) {
    return undefined;
  }

  const version = isIP(value);
  if (version === 4) {
    return `ipv4:${value}`;
  }
  if (version === 6) {
    try {
      const hostname = new URL(`http://[${value}]/`).hostname;
      return `ipv6:${hostname.slice(1, -1).toLowerCase()}`;
    } catch {
      return undefined;
    }
  }

  return undefined;
}

export function getLoginRateLimitKey(
  request: Request,
  trustProxy: boolean,
  hashingSecret: string,
): string {
  const trustedIp = trustProxy ? getTrustedClientIp(request) : undefined;
  const scope = trustedIp ? `client:${trustedIp}` : "shared";
  return createHmac("sha256", hashingSecret).update(scope).digest("base64url");
}

export const dashboardLoginRateLimiter = new LoginRateLimiter();
