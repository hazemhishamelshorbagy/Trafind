/**
 * What: Tests the office's read log and the shape of what it keeps.
 * Why: The exposure audit needs each market-data read, and the log must hold no personal data.
 */
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { describe, expect, test } from "vitest";
import { describeRead, readLog, type ApiReadRecord } from "../services/exposure-records.js";

async function serve(app: express.Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

describe("describeRead", () => {
  test("keeps only the market fields of the query", () => {
    expect(
      describeRead("/api/market/candles", { symbol: "solusdt", interval: "1h", limit: "100", token: "secret" }, 200),
    ).toEqual({
      path: "/api/market/candles",
      query: { symbol: "solusdt", interval: "1h", limit: "100" },
      symbol: "SOLUSDT",
      status: 200,
    });
  });

  test("drops values that are not plain short strings", () => {
    expect(describeRead("/x", { symbol: ["A", "B"], start: "x".repeat(101) }, 200).query).toEqual({});
  });
});

describe("readLog", () => {
  test("records successful GETs once the response is sent, and nothing else", async () => {
    const records: ApiReadRecord[] = [];
    const app = express();
    app.use("/api/market", readLog(async (record) => void records.push(record)));
    app.get("/api/market/candles", (_req, res) => void res.json({ ok: true }));
    app.post("/api/market/candles", (_req, res) => void res.json({ ok: true }));
    app.get("/api/market/missing", (_req, res) => void res.status(404).end());

    await serve(app, async (base) => {
      await fetch(`${base}/api/market/candles?symbol=BTCUSDT&interval=1h`);
      await fetch(`${base}/api/market/candles`, { method: "POST" });
      await fetch(`${base}/api/market/missing?symbol=BTCUSDT`);
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(records).toEqual([
      { path: "/api/market/candles", query: { symbol: "BTCUSDT", interval: "1h" }, symbol: "BTCUSDT", status: 200 },
    ]);
  });

  test("a failed save never changes the response", async () => {
    const app = express();
    app.use(readLog(async () => {
      throw new Error("database down");
    }));
    app.get("/data", (_req, res) => void res.json({ ok: true }));

    await serve(app, async (base) => {
      const response = await fetch(`${base}/data`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    });
  });
});
