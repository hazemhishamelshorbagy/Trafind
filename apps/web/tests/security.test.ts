import assert from "node:assert/strict";
import { test } from "vitest";
import { parseDashboardServerConfig } from "../src/lib/server/dashboard-config-core";
import { handleDashboardBffRequest } from "../src/lib/server/dashboard-bff-core";
import {
  DashboardApiError,
  getHealth,
} from "../src/lib/client";
import {
  createDashboardSessionToken,
  dashboardSessionCookieOptions,
  isExpectedRequestOrigin,
  passwordMatches,
  verifyDashboardSessionToken,
} from "../src/lib/server/session-crypto";
import {
  getLoginRateLimitKey,
  LoginRateLimiter,
} from "../src/lib/server/login-rate-limit";

const sessionSecret = "a-session-signing-secret-with-at-least-32-bytes";

test("dashboard passwords are compared without length-dependent comparison", () => {
  assert.equal(passwordMatches("correct dashboard password", "correct dashboard password"), true);
  assert.equal(passwordMatches("wrong", "correct dashboard password"), false);
});

test("dashboard sessions reject tampering and expired tokens", () => {
  const now = 1_800_000_000_000;
  const token = createDashboardSessionToken(sessionSecret, now);

  assert.equal(verifyDashboardSessionToken(token, sessionSecret, now + 1_000), true);
  assert.equal(verifyDashboardSessionToken(`${token}x`, sessionSecret, now + 1_000), false);
  assert.equal(verifyDashboardSessionToken(token, `${sessionSecret}wrong`, now + 1_000), false);
  assert.equal(
    verifyDashboardSessionToken(token, sessionSecret, now + 8 * 60 * 60 * 1000),
    false,
  );
});

test("dashboard configuration requires strong production secrets and API settings", () => {
  const baseEnvironment: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    DASHBOARD_PASSWORD: "a-unique-dashboard-password",
    DASHBOARD_SESSION_SECRET: sessionSecret,
    DASHBOARD_ORIGIN: "https://dashboard.example.test",
    TRAFIND_API_BASE_URL: "https://api.example.test",
  };

  assert.throws(
    () => parseDashboardServerConfig(baseEnvironment),
    /API_AUTH_TOKEN is required in production/,
  );

  const configured = parseDashboardServerConfig({
    ...baseEnvironment,
    API_AUTH_TOKEN: "test-upstream-token",
  });
  assert.equal(configured.dashboardOrigin, "https://dashboard.example.test");
  assert.equal(configured.apiBaseUrl, "https://api.example.test");
  assert.equal(configured.trustProxy, false);
  assert.equal(
    parseDashboardServerConfig({
      ...baseEnvironment,
      API_AUTH_TOKEN: "test-upstream-token",
      DASHBOARD_TRUST_PROXY: "true",
    }).trustProxy,
    true,
  );
  assert.throws(
    () => parseDashboardServerConfig({
      ...baseEnvironment,
      API_AUTH_TOKEN: "test-upstream-token",
      DASHBOARD_TRUST_PROXY: "1",
    }),
    /DASHBOARD_TRUST_PROXY must be true or false/,
  );
  assert.throws(
    () => parseDashboardServerConfig({
      ...baseEnvironment,
      API_AUTH_TOKEN: "test-upstream-token",
      DASHBOARD_ORIGIN: "http://dashboard.example.test",
    }),
    /DASHBOARD_ORIGIN must be an origin/,
  );
});

test("session cookies are HttpOnly, SameSite=Lax, and Secure only in production", () => {
  const development = dashboardSessionCookieOptions(false);
  const production = dashboardSessionCookieOptions(true);

  assert.equal(development.httpOnly, true);
  assert.equal(development.sameSite, "lax");
  assert.equal(development.secure, false);
  assert.equal(production.httpOnly, true);
  assert.equal(production.sameSite, "lax");
  assert.equal(production.secure, true);
});

test("state-changing requests require the exact configured Origin", () => {
  const allowed = new Request("https://dashboard.example.test/api/auth/logout", {
    method: "POST",
    headers: { Origin: "https://dashboard.example.test" },
  });
  const missing = new Request("https://dashboard.example.test/api/auth/logout", {
    method: "POST",
  });
  const foreign = new Request("https://dashboard.example.test/api/auth/logout", {
    method: "POST",
    headers: { Origin: "https://attacker.example" },
  });

  assert.equal(isExpectedRequestOrigin(allowed, "https://dashboard.example.test"), true);
  assert.equal(isExpectedRequestOrigin(missing, "https://dashboard.example.test"), false);
  assert.equal(isExpectedRequestOrigin(foreign, "https://dashboard.example.test"), false);
});

test("login rate limiter enforces a fixed window and clears successful attempts", () => {
  let now = 1_000;
  const limiter = new LoginRateLimiter({
    maxAttempts: 2,
    windowMs: 1_000,
    maxBuckets: 2,
    now: () => now,
  });

  assert.equal(limiter.consume("client-a").allowed, true);
  assert.equal(limiter.consume("client-a").allowed, true);
  const limited = limiter.consume("client-a");
  assert.equal(limited.allowed, false);
  assert.equal(limited.retryAfterSeconds, 1);
  assert.equal(limiter.bucketCount, 1);

  limiter.reset("client-a");
  assert.equal(limiter.bucketCount, 0);
  assert.equal(limiter.consume("client-a").allowed, true);
  assert.equal(limiter.consume("client-b").allowed, true);
  assert.equal(limiter.bucketCount, 2);
  assert.equal(limiter.consume("client-c").allowed, false);

  now += 1_000;
  assert.equal(limiter.consume("client-c").allowed, true);
  assert.equal(limiter.bucketCount, 1);
});

test("login rate-limit identity ignores untrusted forwarding headers", () => {
  const secret = "a-session-signing-secret-with-at-least-32-bytes";
  const firstSpoof = new Request("https://dashboard.example.test/api/auth/login", {
    headers: {
      "X-Forwarded-For": "203.0.113.1",
      "X-Real-IP": "198.51.100.9",
    },
  });
  const secondSpoof = new Request("https://dashboard.example.test/api/auth/login", {
    headers: {
      "X-Forwarded-For": "203.0.113.2",
      "X-Real-IP": "198.51.100.9",
    },
  });
  const noProxyTrust = getLoginRateLimitKey(firstSpoof, false, secret);
  assert.equal(
    noProxyTrust,
    getLoginRateLimitKey(secondSpoof, false, secret),
  );
  assert.equal(noProxyTrust.includes("198.51.100.9"), false);

  assert.equal(
    getLoginRateLimitKey(firstSpoof, true, secret),
    getLoginRateLimitKey(secondSpoof, true, secret),
  );
  const otherTrustedIp = new Request("https://dashboard.example.test/api/auth/login", {
    headers: { "X-Real-IP": "198.51.100.10" },
  });
  assert.notEqual(
    getLoginRateLimitKey(firstSpoof, true, secret),
    getLoginRateLimitKey(otherTrustedIp, true, secret),
  );
});

test("trusted proxy IPs are validated and invalid values fall back to shared identity", () => {
  const secret = "a-session-signing-secret-with-at-least-32-bytes";
  const invalidIp = new Request("https://dashboard.example.test/api/auth/login", {
    headers: {
      "X-Real-IP": "not-an-ip",
      "X-Forwarded-For": "203.0.113.4",
    },
  });
  const noIp = new Request("https://dashboard.example.test/api/auth/login");

  assert.equal(
    getLoginRateLimitKey(invalidIp, true, secret),
    getLoginRateLimitKey(noIp, true, secret),
  );
});

test("unauthenticated BFF calls are rejected before reaching the API", async () => {
  let upstreamCalls = 0;
  const response = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/paper-trading/accounts"),
    ["paper-trading", "accounts"],
    { apiBaseUrl: "http://localhost:4000" },
    () => false,
    async () => {
      upstreamCalls += 1;
      return Response.json({ success: true });
    },
  );

  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.equal(upstreamCalls, 0);
});

test("authenticated account listing reaches the allowlisted API with server auth", async () => {
  let upstreamUrl = "";
  let upstreamAuthorization = "";
  const apiToken = "server-only-test-token";
  const response = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/paper-trading/accounts"),
    ["paper-trading", "accounts"],
    { apiBaseUrl: "http://localhost:4000", apiAuthToken: apiToken },
    () => true,
    async (input, init) => {
      upstreamUrl = String(input);
      upstreamAuthorization = new Headers(init?.headers).get("authorization") ?? "";
      return Response.json({ success: true, data: [] });
    },
  );
  const responseText = await response.text();

  assert.equal(response.status, 200);
  assert.equal(upstreamUrl, "http://localhost:4000/api/paper-trading/accounts");
  assert.equal(upstreamAuthorization, `Bearer ${apiToken}`);
  assert.equal(responseText.includes(apiToken), false);
});

test("account status updates validate Origin and allow only active or paused", async () => {
  let upstreamCalls = 0;
  let upstreamBody = "";
  const config = {
    apiBaseUrl: "http://localhost:4000",
    apiAuthToken: "server-only-test-token",
    dashboardOrigin: "http://localhost:3000",
  };
  const accountId = "a3785a19-8efc-4c7f-99a6-6489a5c1a745";

  const validResponse = await handleDashboardBffRequest(
    new Request(`http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}`, {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "paused" }),
    }),
    ["paper-trading", "accounts", accountId],
    config,
    () => true,
    async (_input, init) => {
      upstreamCalls += 1;
      upstreamBody = String(init?.body);
      return Response.json({ success: true, data: { status: "paused" } });
    },
  );

  assert.equal(validResponse.status, 200);
  assert.equal(upstreamCalls, 1);
  assert.deepEqual(JSON.parse(upstreamBody), { status: "paused" });

  const invalidResponse = await handleDashboardBffRequest(
    new Request(`http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}`, {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "active", maxDrawdownLocked: false }),
    }),
    ["paper-trading", "accounts", accountId],
    config,
    () => true,
    async () => {
      upstreamCalls += 1;
      return Response.json({ success: true });
    },
  );

  assert.equal(invalidResponse.status, 400);
  assert.equal(upstreamCalls, 1);

  const arrayStatusResponse = await handleDashboardBffRequest(
    new Request(`http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}`, {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: ["paused"] }),
    }),
    ["paper-trading", "accounts", accountId],
    config,
    () => true,
    async () => {
      upstreamCalls += 1;
      return Response.json({ success: true });
    },
  );
  assert.equal(arrayStatusResponse.status, 400);
  assert.equal(upstreamCalls, 1);

  for (const origin of [undefined, "https://attacker.example"]) {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (origin) {
      headers.set("Origin", origin);
    }
    const rejectedMutation = await handleDashboardBffRequest(
      new Request(`http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ status: "paused" }),
      }),
      ["paper-trading", "accounts", accountId],
      config,
      () => true,
      async () => {
        upstreamCalls += 1;
        return Response.json({ success: true });
      },
    );
    assert.equal(rejectedMutation.status, 403);
  }
  assert.equal(upstreamCalls, 1);
});

test("BFF rejects unknown routes and query parameters rather than proxying them", async () => {
  let upstreamCalls = 0;
  const fetcher: typeof fetch = async () => {
    upstreamCalls += 1;
    return Response.json({ success: true });
  };

  const unknownRoute = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/proxy"),
    ["proxy"],
    { apiBaseUrl: "http://localhost:4000" },
    () => true,
    fetcher,
  );
  const invalidQuery = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/market/candles?symbol=SOLUSDT&url=https://evil.test"),
    ["market", "candles"],
    { apiBaseUrl: "http://localhost:4000" },
    () => true,
    fetcher,
  );

  assert.equal(unknownRoute.status, 404);
  assert.equal(invalidQuery.status, 400);
  assert.equal(upstreamCalls, 0);
});

test("risk-lock re-arm maps only the supported POST endpoint", async () => {
  let upstreamUrl = "";
  let upstreamMethod = "";
  const accountId = "a3785a19-8efc-4c7f-99a6-6489a5c1a745";
  const request = new Request(
    `http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}/rearm-risk-lock`,
    {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
    },
  );
  const config = {
    apiBaseUrl: "http://localhost:4000",
    dashboardOrigin: "http://localhost:3000",
  };
  const rejected = await handleDashboardBffRequest(
    new Request(
      `http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}/rearm-risk-lock`,
      { method: "POST" },
    ),
    ["paper-trading", "accounts", accountId, "rearm-risk-lock"],
    config,
    () => true,
    async () => {
      throw new Error("Rejected request reached upstream");
    },
  );
  assert.equal(rejected.status, 403);

  const response = await handleDashboardBffRequest(
    request,
    ["paper-trading", "accounts", accountId, "rearm-risk-lock"],
    config,
    () => true,
    async (input, init) => {
      upstreamUrl = String(input);
      upstreamMethod = init?.method ?? "";
      return Response.json({ success: true, data: {} });
    },
  );

  assert.equal(response.status, 200);
  assert.equal(upstreamUrl, `http://localhost:4000/api/paper-trading/accounts/${accountId}/rearm-risk-lock`);
  assert.equal(upstreamMethod, "POST");
});

test("account detail and recent-trades endpoints preserve their Express paths", async () => {
  const accountId = "a3785a19-8efc-4c7f-99a6-6489a5c1a745";
  const upstreamUrls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    upstreamUrls.push(String(input));
    return Response.json({ success: true, data: {} });
  };
  const config = { apiBaseUrl: "http://localhost:4000" };

  const detail = await handleDashboardBffRequest(
    new Request(`http://localhost:3000/api/dashboard/paper-trading/accounts/${accountId}`),
    ["paper-trading", "accounts", accountId],
    config,
    () => true,
    fetcher,
  );
  const trades = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/paper-trading/trades?limit=7"),
    ["paper-trading", "trades"],
    config,
    () => true,
    fetcher,
  );

  assert.equal(detail.status, 200);
  assert.equal(trades.status, 200);
  assert.deepEqual(upstreamUrls, [
    `http://localhost:4000/api/paper-trading/accounts/${accountId}`,
    "http://localhost:4000/api/paper-trading/trades?limit=7",
  ]);
});

test("BFF validates candle filters and forwards only supported parameters", async () => {
  let upstreamUrl = "";
  const response = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/market/candles?symbol=SOLUSDT&marketType=usdm&interval=1h&limit=20"),
    ["market", "candles"],
    { apiBaseUrl: "http://localhost:4000" },
    () => true,
    async (input) => {
      upstreamUrl = String(input);
      return Response.json({ success: true, data: { candles: [] } });
    },
  );

  assert.equal(response.status, 200);
  assert.equal(
    upstreamUrl,
    "http://localhost:4000/api/market/candles?symbol=SOLUSDT&marketType=usdm&interval=1h&limit=20",
  );
});

test("upstream errors are normalized without forwarding internal details", async () => {
  const response = await handleDashboardBffRequest(
    new Request("http://localhost:3000/api/dashboard/paper-trading/accounts"),
    ["paper-trading", "accounts"],
    { apiBaseUrl: "http://localhost:4000" },
    () => true,
    async () => Response.json(
      { success: false, error: { message: "private database connection details" } },
      { status: 500 },
    ),
  );
  const body = await response.text();

  assert.equal(response.status, 502);
  assert.equal(body.includes("private database connection details"), false);
});

test("browser API client uses the same-origin BFF and normalizes failures", async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  try {
    const statusCases = [
      [401, "UNAUTHORIZED", "Your dashboard session has expired. Sign in again."],
      [403, "FORBIDDEN", "This dashboard request is not allowed."],
      [502, "UPSTREAM_ERROR", "The dashboard service is temporarily unavailable."],
      [503, "SERVICE_UNAVAILABLE", "The dashboard service is temporarily unavailable."],
    ] as const;
    for (const [status, code, message] of statusCases) {
      globalThis.fetch = async (input, init) => {
        requestedUrls.push(String(input));
        assert.equal(init?.credentials, "same-origin");
        assert.equal(new Headers(init?.headers).has("authorization"), false);
        return Response.json(
          { success: false, error: { code, message: "private detail" } },
          { status },
        );
      };

      await assert.rejects(
        getHealth(),
        (error: unknown) =>
          error instanceof DashboardApiError &&
          error.status === status &&
          error.code === code &&
          error.message === message,
      );
    }

    assert.equal(requestedUrls.length, statusCases.length);
    assert.equal(
      requestedUrls.every((url) => url === "/api/dashboard/health"),
      true,
    );

    globalThis.fetch = async () => {
      throw new Error("network details");
    };
    await assert.rejects(
      getHealth(),
      (error: unknown) =>
        error instanceof DashboardApiError &&
        error.status === 0 &&
        error.code === "NETWORK_ERROR",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("BFF forwards any well-formed symbol and leaves the allowlist to the API", async () => {
  const upstreamUrls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    upstreamUrls.push(String(input));
    return Response.json({ success: true, data: { candles: [] } });
  };
  const request = (symbol: string) =>
    handleDashboardBffRequest(
      new Request(`http://localhost:3000/api/dashboard/market/candles?symbol=${encodeURIComponent(symbol)}`),
      ["market", "candles"],
      { apiBaseUrl: "http://localhost:4000" },
      () => true,
      fetcher,
    );

  assert.equal((await request("BTCUSDT")).status, 200);
  for (const malformed of ["", "solusdt", "SOL/USDT", "SOLUSDT&x=1", "A".repeat(21)]) {
    assert.equal((await request(malformed)).status, 400, malformed);
  }
  assert.deepEqual(upstreamUrls, [
    "http://localhost:4000/api/market/candles?symbol=BTCUSDT",
  ]);
});
