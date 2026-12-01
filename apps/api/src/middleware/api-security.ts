import { timingSafeEqual } from "node:crypto";
import cors from "cors";
import type { Express, RequestHandler } from "express";

interface ApiSecurityOptions {
  apiAuthToken?: string;
  corsOrigin: string;
  rateLimitMax: number;
  rateLimitWindowMs: number;
}

interface RateLimitOptions {
  max: number;
  windowMs: number;
  now?: () => number;
}

interface RateLimitWindow {
  count: number;
  resetAt: number;
}

export function parseCorsOrigins(value: string): string[] {
  const entries = value.split(",").map((origin) => origin.trim());

  if (entries.length === 0 || entries.some((origin) => origin.length === 0)) {
    throw new Error("CORS_ORIGIN must contain one or more valid origins");
  }

  return [...new Set(entries.map((origin) => {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS origin "${origin}"`);
    }

    if (
      !["http:", "https:"].includes(parsedOrigin.protocol) ||
      parsedOrigin.origin === "null" ||
      parsedOrigin.pathname !== "/" ||
      parsedOrigin.search !== "" ||
      parsedOrigin.hash !== "" ||
      parsedOrigin.username !== "" ||
      parsedOrigin.password !== ""
    ) {
      throw new Error(`Invalid CORS origin "${origin}"`);
    }

    return parsedOrigin.origin;
  }))];
}

export function createCorsOriginGuard(
  allowedOrigins: readonly string[],
): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req, res, next) => {
    const origin = req.get("origin");

    if (origin && !allowed.has(origin)) {
      res.status(403).json({
        success: false,
        error: { message: "Origin is not allowed" },
      });
      return;
    }

    next();
  };
}

function hasValidBearerToken(
  authorization: string | undefined,
  expectedToken: string,
): boolean {
  const match = authorization?.match(/^Bearer ([^\s]+)$/i);
  if (!match) {
    return false;
  }

  const candidate = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(expectedToken, "utf8");

  return (
    candidate.length === expected.length &&
    timingSafeEqual(candidate, expected)
  );
}

export function createAuthenticationMiddleware(
  apiAuthToken?: string,
): RequestHandler {
  return (req, res, next) => {
    if (!apiAuthToken) {
      next();
      return;
    }

    const pathname = req.originalUrl.split("?", 1)[0];
    if (req.method === "GET" && pathname === "/api/health") {
      next();
      return;
    }

    if (!hasValidBearerToken(req.get("authorization"), apiAuthToken)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      res.status(401).json({
        success: false,
        error: { message: "Unauthorized" },
      });
      return;
    }

    next();
  };
}

/**
 * In-memory limits are process-local and are suitable only for single-instance deployment.
 */
export function createRateLimitMiddleware({
  max,
  windowMs,
  now = Date.now,
}: RateLimitOptions): RequestHandler {
  if (!Number.isInteger(max) || max < 1) {
    throw new Error("Rate limit maximum must be a positive integer");
  }
  if (!Number.isInteger(windowMs) || windowMs < 1) {
    throw new Error("Rate limit window must be a positive integer");
  }

  const requestsByIp = new Map<string, RateLimitWindow>();
  const cleanupIntervalMs = Math.min(windowMs, 60_000);
  let nextCleanupAt = 0;

  return (req, res, next) => {
    const currentTime = now();

    if (currentTime >= nextCleanupAt) {
      for (const [ip, rateLimitWindow] of requestsByIp) {
        if (rateLimitWindow.resetAt <= currentTime) {
          requestsByIp.delete(ip);
        }
      }
      nextCleanupAt = currentTime + cleanupIntervalMs;
    }

    const ip = req.ip || req.socket.remoteAddress || "unknown";
    let rateLimitWindow = requestsByIp.get(ip);

    if (!rateLimitWindow || rateLimitWindow.resetAt <= currentTime) {
      rateLimitWindow = {
        count: 0,
        resetAt: currentTime + windowMs,
      };
      requestsByIp.set(ip, rateLimitWindow);
    }

    res.setHeader("RateLimit-Limit", String(max));

    if (rateLimitWindow.count >= max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((rateLimitWindow.resetAt - currentTime) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        success: false,
        error: { message: "Too many requests" },
      });
      return;
    }

    rateLimitWindow.count++;
    res.setHeader(
      "RateLimit-Remaining",
      String(max - rateLimitWindow.count),
    );
    next();
  };
}

export function configureApiSecurity(
  app: Express,
  options: ApiSecurityOptions,
): void {
  const allowedOrigins = parseCorsOrigins(options.corsOrigin);

  app.use(createCorsOriginGuard(allowedOrigins));
  app.use(cors({ origin: allowedOrigins }));
  app.use(
    "/api",
    createRateLimitMiddleware({
      max: options.rateLimitMax,
      windowMs: options.rateLimitWindowMs,
    }),
  );
  app.use("/api", createAuthenticationMiddleware(options.apiAuthToken));
}
