import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "vitest";
import type { AddressInfo } from "node:net";
import express from "express";
import type { ErrorRequestHandler } from "express";
import {
  configureApiSecurity,
  createRateLimitMiddleware,
  parseCorsOrigins,
} from "../middleware/api-security.js";
import { requestIdMiddleware } from "../middleware/request-id.js";
import { envSchema } from "../config/env.js";

async function withServer(
  app: express.Express,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Test HTTP server did not bind to a TCP port");
  }

  try {
    await run(`http://127.0.0.1:${(address as AddressInfo).port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("API auth protects routes and leaves GET health public", async () => {
  const app = express();
  configureApiSecurity(app, {
    apiAuthToken: "test-secret",
    corsOrigin: "https://ui.example",
    rateLimitMax: 100,
    rateLimitWindowMs: 60_000,
  });
  app.get("/api/health", (_req, res) => res.sendStatus(200));
  app.get("/api/private", (_req, res) => res.sendStatus(200));

  await withServer(app, async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/private`)).status, 401);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/private`, {
          headers: { Authorization: "Bearer wrong-token" },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/private`, {
          headers: { Authorization: "Bearer test-secret" },
        })
      ).status,
      200,
    );
  });

  const developmentApp = express();
  configureApiSecurity(developmentApp, {
    corsOrigin: "http://localhost:3000",
    rateLimitMax: 100,
    rateLimitWindowMs: 60_000,
  });
  developmentApp.get("/api/private", (_req, res) => res.sendStatus(200));

  await withServer(developmentApp, async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/private`)).status, 200);
  });
});

test("request IDs are assigned before security checks and JSON parsing", async () => {
  const app = express();
  app.use(requestIdMiddleware);
  configureApiSecurity(app, {
    apiAuthToken: "test-secret",
    corsOrigin: "https://ui.example",
    rateLimitMax: 100,
    rateLimitWindowMs: 60_000,
  });
  app.use(express.json());
  app.post("/api/private", (_req, res) => res.sendStatus(200));
  const malformedJsonHandler: ErrorRequestHandler = (
    _error,
    _req,
    res,
    _next,
  ) => {
    res.sendStatus(400);
  };
  app.use(malformedJsonHandler);

  await withServer(app, async (baseUrl) => {
    const unauthorized = await fetch(`${baseUrl}/api/private`);
    assert.equal(unauthorized.status, 401);
    assert.match(
      unauthorized.headers.get("x-request-id") ?? "",
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    const malformedJson = await fetch(`${baseUrl}/api/private`, {
      method: "POST",
      headers: {
        Authorization: "Bearer test-secret",
        "Content-Type": "application/json",
      },
      body: "{",
    });
    assert.equal(malformedJson.status, 400);
    assert.match(
      malformedJson.headers.get("x-request-id") ?? "",
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });
});

test("CORS allows configured origins and handles preflight before auth", async () => {
  const app = express();
  configureApiSecurity(app, {
    apiAuthToken: "test-secret",
    corsOrigin: "https://ui.example, https://admin.example",
    rateLimitMax: 100,
    rateLimitWindowMs: 60_000,
  });
  app.get("/api/private", (_req, res) => res.sendStatus(200));

  assert.deepEqual(
    parseCorsOrigins("https://ui.example, https://admin.example"),
    ["https://ui.example", "https://admin.example"],
  );
  assert.throws(() => parseCorsOrigins("https://ui.example/path"));

  await withServer(app, async (baseUrl) => {
    const preflight = await fetch(`${baseUrl}/api/private`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://ui.example",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get("access-control-allow-origin"),
      "https://ui.example",
    );

    const unauthorizedOrigin = await fetch(`${baseUrl}/api/private`, {
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(unauthorizedOrigin.status, 403);
  });
});

test("rate limiting isolates IPs and expires old windows", async () => {
  let currentTime = 1_000;
  const app = express();
  app.set("trust proxy", true);
  app.use(
    createRateLimitMiddleware({
      max: 2,
      windowMs: 60_000,
      now: () => currentTime,
    }),
  );
  app.get("/", (_req, res) => res.sendStatus(200));

  await withServer(app, async (baseUrl) => {
    const request = (ip: string) =>
      fetch(baseUrl, { headers: { "X-Forwarded-For": ip } });

    assert.equal((await request("192.0.2.1")).status, 200);
    assert.equal((await request("192.0.2.1")).status, 200);
    assert.equal((await request("192.0.2.1")).status, 429);
    assert.equal((await request("192.0.2.2")).status, 200);

    currentTime += 60_001;
    assert.equal((await request("192.0.2.1")).status, 200);
  });
});

test("only this computer can connect unless a token is set", () => {
  assert.equal(envSchema.parse({}).HOST, "127.0.0.1");
  assert.equal(envSchema.parse({ API_AUTH_TOKEN: " " }).API_AUTH_TOKEN, undefined);
  for (const HOST of ["0.0.0.0", "::", "192.168.1.5"]) {
    assert.equal(envSchema.safeParse({ HOST }).success, false);
    assert.equal(envSchema.safeParse({ HOST, API_AUTH_TOKEN: "" }).success, false);
    assert.equal(envSchema.safeParse({ HOST, API_AUTH_TOKEN: "configured-secret" }).success, true);
  }
  assert.equal(envSchema.safeParse({ NODE_ENV: "production", API_AUTH_TOKEN: "" }).success, false);
});

test("API defaults and production token validation are enforced", () => {
  const defaults = envSchema.parse({ NODE_ENV: "test" });
  assert.equal(defaults.API_AUTH_TOKEN, undefined);
  assert.equal(defaults.CORS_ORIGIN, "http://localhost:3000");
  assert.equal(defaults.RATE_LIMIT_MAX, 100);
  assert.equal(defaults.RATE_LIMIT_WINDOW_MS, 60_000);
  assert.equal(
    envSchema.safeParse({ NODE_ENV: "production" }).success,
    false,
  );
  assert.equal(
    envSchema.safeParse({
      NODE_ENV: "production",
      API_AUTH_TOKEN: "configured-secret",
    }).success,
    true,
  );
});
