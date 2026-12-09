import { test } from "vitest";
import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket, { WebSocketServer } from "ws";
import {
  connectBinanceWebSocket,
  getJitteredReconnectDelay,
  getReconnectRepairStartTime,
  type BinanceWebSocketDependencies
} from "../binance-websocket.client.js";
import type { BinanceWebSocketMessage } from "../../types/market.types.js";

test("WebSocket reconnect, live-write failure, and buffer overflow recovery", async () => {
  type RepairParams = Parameters<
    NonNullable<BinanceWebSocketDependencies["repairMissingCandles"]>
  >[0];
  
  async function createLocalServer(): Promise<{
    server: WebSocketServer;
    url: string;
  }> {
    const server = new WebSocketServer({
      host: "127.0.0.1",
      port: 0
    });
    await once(server, "listening");
  
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Local WebSocket server did not bind to a TCP port");
    }
  
    return {
      server,
      url: `ws://127.0.0.1:${address.port}`
    };
  }
  
  async function closeLocalServer(server: WebSocketServer): Promise<void> {
    for (const client of server.clients) {
      client.close();
    }
  
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }
  
  async function waitFor(
    signal: Promise<void>,
    description: string,
    timeoutMs = 5_000
  ): Promise<void> {
    let timeout: NodeJS.Timeout | undefined;
  
    try {
      await Promise.race([
        signal,
        new Promise<void>((_resolve, reject) => {
          timeout = setTimeout(
            () => reject(new Error(`Timed out waiting for ${description}`)),
            timeoutMs
          );
        })
      ]);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }
  
  async function verifyReconnectRepair(): Promise<void> {
    const { server, url } = await createLocalServer();
    const disconnectedAt = Date.parse("2026-11-20T12:30:00.000Z");
    const reconnectedAt = disconnectedAt + 5_000;
    const repairCalls: RepairParams[] = [];
    const recoveryMarketTypes: string[] = [];
    let connectionCount = 0;
    let clockCalls = 0;
    let resolveSecondConnection: () => void = () => {};
    let resolveRepairCall: () => void = () => {};
    const secondConnection = new Promise<void>((resolve) => {
      resolveSecondConnection = resolve;
    });
    const repairCalled = new Promise<void>((resolve) => {
      resolveRepairCall = resolve;
    });
  
    server.on("connection", (peer) => {
      connectionCount++;
  
      if (connectionCount === 1) {
        setTimeout(() => peer.close(), 20);
      } else if (connectionCount === 2) {
        resolveSecondConnection();
      }
    });
  
    const dependencies: BinanceWebSocketDependencies = {
      createSocket: () => new WebSocket(url),
      recoverMissingCandles: async (params) => {
        recoveryMarketTypes.push(params.marketType ?? "SPOT");
      },
      repairMissingCandles: async (params) => {
        repairCalls.push(params);
        resolveRepairCall();
        return { repaired: 0, remaining: 0 };
      },
      now: () => {
        clockCalls++;
        return clockCalls === 1 ? disconnectedAt : reconnectedAt;
      },
      random: () => 0
    };
  
    const feed = connectBinanceWebSocket({
      symbol: "SOLUSDT",
      interval: "1h",
      marketType: "USD_M_FUTURES"
    }, dependencies);
  
    try {
      await waitFor(secondConnection, "the WebSocket reconnect");
      await waitFor(repairCalled, "the reconnect range repair");
  
      assert.equal(connectionCount, 2);
      assert.deepEqual(recoveryMarketTypes, ["USD_M_FUTURES"]);
      assert.equal(repairCalls.length, 1);
      assert.equal(repairCalls[0].marketType, "USD_M_FUTURES");
      assert.equal(
        repairCalls[0].startTime.getTime(),
        getReconnectRepairStartTime(disconnectedAt, "1h").getTime()
      );
      assert.equal(repairCalls[0].endTime.getTime(), reconnectedAt);
    } finally {
      feed.close();
      await closeLocalServer(server);
    }
  }
  
  async function verifyFailedLiveWriteRepair(): Promise<void> {
    const { server, url } = await createLocalServer();
    const candleOpenTime = Date.parse("2026-11-20T10:00:00.000Z");
    const recoveryEndTime = candleOpenTime + 2 * 60 * 60 * 1000;
    let resolveRepairCall: () => void = () => {};
    let repairParams: RepairParams | undefined;
    const repairCalled = new Promise<void>((resolve) => {
      resolveRepairCall = resolve;
    });
  
    const message: BinanceWebSocketMessage = {
      e: "kline",
      s: "SOLUSDT",
      k: {
        t: candleOpenTime,
        T: candleOpenTime + 60 * 60 * 1000 - 1,
        s: "SOLUSDT",
        i: "1h",
        o: "100",
        c: "101",
        h: "102",
        l: "99",
        v: "10",
        n: 10,
        x: true,
        q: "1000",
        V: "5",
        Q: "500"
      }
    };
  
    server.on("connection", (peer) => {
      setTimeout(() => peer.send(JSON.stringify(message)), 20);
    });
  
    const dependencies: BinanceWebSocketDependencies = {
      createSocket: () => new WebSocket(url),
      processLiveCandle: async () => {
        throw new Error("Simulated persistence failure");
      },
      recoverMissingCandles: async () => {},
      repairMissingCandles: async (params) => {
        repairParams = params;
        resolveRepairCall();
        return { repaired: 1, remaining: 0 };
      },
      now: () => recoveryEndTime
    };
  
    const feed = connectBinanceWebSocket({
      symbol: "SOLUSDT",
      interval: "1h",
      marketType: "USD_M_FUTURES"
    }, dependencies);
  
    try {
      await waitFor(repairCalled, "repair after a failed live write");
  
      assert.ok(repairParams);
      assert.equal(repairParams.symbol, "SOLUSDT");
      assert.equal(repairParams.interval, "1h");
      assert.equal(repairParams.marketType, "USD_M_FUTURES");
      assert.equal(repairParams.startTime.getTime(), candleOpenTime);
      assert.equal(repairParams.endTime.getTime(), recoveryEndTime);
    } finally {
      feed.close();
      await closeLocalServer(server);
    }
  }
  
  async function verifyRecoveryFailureRetries(): Promise<void> {
    const { server, url } = await createLocalServer();
    const disconnectedAt = Date.parse("2026-11-20T12:30:00.000Z");
    const reconnectAt = disconnectedAt + 5_000;
    const repairCalls: RepairParams[] = [];
    let connectionCount = 0;
    let recoveryAttempts = 0;
    let clockCalls = 0;
    let resolveSecondConnection: () => void = () => {};
    let resolveRepairCall: () => void = () => {};
    const secondConnection = new Promise<void>((resolve) => {
      resolveSecondConnection = resolve;
    });
    const repairCalled = new Promise<void>((resolve) => {
      resolveRepairCall = resolve;
    });
  
    server.on("connection", () => {
      connectionCount++;
  
      if (connectionCount === 2) {
        resolveSecondConnection();
      }
    });
  
    const dependencies: BinanceWebSocketDependencies = {
      createSocket: () => new WebSocket(url),
      recoverMissingCandles: async () => {
        recoveryAttempts++;
        throw new Error("Simulated REST recovery failure");
      },
      repairMissingCandles: async (params) => {
        repairCalls.push(params);
        resolveRepairCall();
        return { repaired: 1, remaining: 0 };
      },
      now: () => {
        clockCalls++;
        return clockCalls === 1 ? disconnectedAt : reconnectAt;
      },
      random: () => 0
    };
  
    const feed = connectBinanceWebSocket({
      symbol: "SOLUSDT",
      interval: "1h",
      marketType: "USD_M_FUTURES"
    }, dependencies);
  
    try {
      await waitFor(secondConnection, "a reconnect after failed recovery");
      await waitFor(repairCalled, "recovery repair on the next connection");
  
      assert.equal(connectionCount, 2);
      assert.equal(recoveryAttempts, 1);
      assert.equal(repairCalls.length, 1);
      assert.equal(repairCalls[0].marketType, "USD_M_FUTURES");
      assert.equal(
        repairCalls[0].startTime.getTime(),
        getReconnectRepairStartTime(disconnectedAt, "1h").getTime()
      );
      assert.equal(repairCalls[0].endTime.getTime(), reconnectAt);
    } finally {
      feed.close();
      await closeLocalServer(server);
    }
  }
  
  async function verifyBufferOverflowRepairsDroppedRange(): Promise<void> {
    const { server, url } = await createLocalServer();
    const bufferedCandleStart = Date.parse("2026-11-19T00:00:00.000Z");
    const disconnectedAt = Date.parse("2026-11-20T12:30:00.000Z");
    const reconnectedAt = disconnectedAt + 5_000;
    const expectedOverflowStart = bufferedCandleStart + 1_000 * 60_000;
    const repairCalls: RepairParams[] = [];
    let connectionCount = 0;
    let processedMessages = 0;
    let clockCalls = 0;
    let resolveInitialRecovery: () => void = () => {};
    let resolveSecondConnection: () => void = () => {};
    let resolveRepairCall: () => void = () => {};
    let resolveBufferedProcessing: () => void = () => {};
    const initialRecovery = new Promise<void>((resolve) => {
      resolveInitialRecovery = resolve;
    });
    const secondConnection = new Promise<void>((resolve) => {
      resolveSecondConnection = resolve;
    });
    const repairCalled = new Promise<void>((resolve) => {
      resolveRepairCall = resolve;
    });
    const bufferedMessagesProcessed = new Promise<void>((resolve) => {
      resolveBufferedProcessing = resolve;
    });
  
    server.on("connection", (peer) => {
      connectionCount++;
  
      if (connectionCount === 1) {
        let messageIndex = 0;
        const sender = setInterval(() => {
          if (peer.readyState !== WebSocket.OPEN || messageIndex >= 1_001) {
            clearInterval(sender);
            return;
          }
  
          const openTime = bufferedCandleStart + messageIndex * 60_000;
          const message: BinanceWebSocketMessage = {
            e: "kline",
            s: "SOLUSDT",
            k: {
              t: openTime,
              T: openTime + 60_000 - 1,
              s: "SOLUSDT",
              i: "1m",
              o: "100",
              c: "101",
              h: "102",
              l: "99",
              v: "10",
              n: 10,
              x: true,
              q: "1000",
              V: "5",
              Q: "500"
            }
          };
          peer.send(JSON.stringify(message));
          messageIndex++;
        }, 1);
  
        peer.on("close", () => {
          clearInterval(sender);
          resolveInitialRecovery();
        });
      } else if (connectionCount === 2) {
        resolveSecondConnection();
      }
    });
  
    const dependencies: BinanceWebSocketDependencies = {
      createSocket: () => new WebSocket(url),
      processLiveCandle: async () => {
        processedMessages++;
  
        if (processedMessages === 1_000) {
          resolveBufferedProcessing();
        }
      },
      recoverMissingCandles: () => initialRecovery,
      repairMissingCandles: async (params) => {
        repairCalls.push(params);
        resolveRepairCall();
        return { repaired: 1, remaining: 0 };
      },
      now: () => {
        clockCalls++;
        return clockCalls === 1 ? disconnectedAt : reconnectedAt;
      },
      random: () => 0
    };
  
    const feed = connectBinanceWebSocket({
      symbol: "SOLUSDT",
      interval: "1m",
      marketType: "SPOT"
    }, dependencies);
  
    try {
      await waitFor(
        secondConnection,
        "reconnect after recovery-buffer overflow",
        15_000
      );
      await waitFor(repairCalled, "repair for the dropped buffered range");
      await waitFor(bufferedMessagesProcessed, "processing buffered candles");
  
      assert.equal(connectionCount, 2);
      assert.equal(repairCalls.length, 1);
      assert.equal(
        repairCalls[0].startTime.getTime(),
        expectedOverflowStart
      );
      assert.equal(repairCalls[0].endTime.getTime(), reconnectedAt);
      assert.equal(processedMessages, 1_000);
    } finally {
      feed.close();
      await closeLocalServer(server);
    }
  }
  
  assert.equal(getJitteredReconnectDelay(1_000, 0), 500);
  assert.equal(getJitteredReconnectDelay(1_000, 1), 1_000);
  assert.equal(
    getReconnectRepairStartTime(
      Date.parse("2026-11-20T12:30:00.000Z"),
      "1h"
    ).toISOString(),
    "2026-11-20T11:00:00.000Z"
  );
  assert.throws(() => getJitteredReconnectDelay(0, 0.5), /Invalid reconnect/);
  
  await verifyReconnectRepair();
  await verifyFailedLiveWriteRepair();
  await verifyRecoveryFailureRetries();
  await verifyBufferOverflowRepairsDroppedRange();
  
  console.log("Binance reconnect and live-write recovery tests passed.");
});
