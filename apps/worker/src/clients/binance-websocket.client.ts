/**
 * What: Maintains the Binance live-kline WebSocket connection.
 * Why: Processes closed candles, buffers during recovery, heartbeats, and reconnects safely.
 */
import WebSocket from "ws";
import { processLiveCandle } from "../services/live-candle.service.js";
import { DEFAULT_TRADING_SYMBOLS } from "@trafind/trading-core";
import { recoverMissingCandles } from "../services/data-recovery.service.js";
import { repairMissingCandles } from "../services/data-repair.service.js";
import {
  BinanceInterval,
  BinanceMarketType,
  BinanceWebSocketMessage,
  INTERVAL_DURATION
} from "../types/market.types.js";

const INITIAL_RECONNECT_DELAY = 1_000;
const MAX_RECONNECT_DELAY = 30_000;
const HEARTBEAT_INTERVAL = 30_000;
const STABLE_CONNECTION_DURATION = 60_000;
const MAX_BUFFERED_MESSAGES = 1_000;

export interface BinanceWebSocketOptions {
  symbol?: string;
  interval?: BinanceInterval;
  marketType?: BinanceMarketType;
}

export interface BinanceWebSocketDependencies {
  createSocket?: (url: string) => WebSocket;
  processLiveCandle?: typeof processLiveCandle;
  recoverMissingCandles?: typeof recoverMissingCandles;
  repairMissingCandles?: typeof repairMissingCandles;
  now?: () => number;
  random?: () => number;
}

export function getJitteredReconnectDelay(
  baseDelay: number,
  randomValue: number
): number {
  if (
    !Number.isFinite(baseDelay) ||
    baseDelay <= 0 ||
    !Number.isFinite(randomValue) ||
    randomValue < 0 ||
    randomValue > 1
  ) {
    throw new Error("Invalid reconnect delay input");
  }

  return Math.max(
    1,
    Math.floor(baseDelay * (0.5 + randomValue * 0.5))
  );
}

export function getReconnectRepairStartTime(
  disconnectedAt: number,
  interval: BinanceInterval
): Date {
  if (!Number.isFinite(disconnectedAt) || disconnectedAt < 0) {
    throw new Error("Invalid disconnection time");
  }

  const intervalDuration = INTERVAL_DURATION[interval];
  const previousCandleOpen =
    Math.floor(disconnectedAt / intervalDuration) * intervalDuration
      - intervalDuration;

  return new Date(Math.max(0, previousCandleOpen));
}

export function buildBinanceWebSocketUrl({
  symbol = DEFAULT_TRADING_SYMBOLS[0],
  interval = "1m",
  marketType = "SPOT"
}: BinanceWebSocketOptions = {}) {
  const streamHost = marketType === "SPOT"
    ? "stream.binance.com:9443"
    : "fstream.binance.com";

  return `wss://${streamHost}/ws/${symbol.toLowerCase()}@kline_${interval}`;
}

export function connectBinanceWebSocket(
  options: BinanceWebSocketOptions = {},
  dependencies: BinanceWebSocketDependencies = {}
) {
  const { symbol = DEFAULT_TRADING_SYMBOLS[0], interval = "1m", marketType = "SPOT" } = options;
  const binanceWsUrl = buildBinanceWebSocketUrl(options);
  const createSocket =
    dependencies.createSocket ?? ((url: string) => new WebSocket(url));
  const processCandle = dependencies.processLiveCandle ?? processLiveCandle;
  const recover = dependencies.recoverMissingCandles ?? recoverMissingCandles;
  const repair = dependencies.repairMissingCandles ?? repairMissingCandles;
  const now = dependencies.now ?? (() => Date.now());
  const random = dependencies.random ?? (() => Math.random());

  let connectionId = 0;
  let recoveryPromise: Promise<void> | null = null;
  let socket: WebSocket | null = null;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let heartbeatTimer: NodeJS.Timeout | null = null;
  let stableConnectionTimer: NodeJS.Timeout | null = null;
  let reconnectDelay = INITIAL_RECONNECT_DELAY;
  let shouldReconnect = true;
  let recoveryInProgress = false;
  let disconnectedAt: number | null = null;
  let bufferOverflowStartTime: number | null = null;
  let bufferOverflowVersion = 0;

  const messageBuffer: BinanceWebSocketMessage[] = [];

  function isCurrentConnection(
    currentConnectionId: number,
    currentSocket: WebSocket
  ): boolean {
    return (
      shouldReconnect &&
      currentConnectionId === connectionId &&
      socket === currentSocket
    );
  }

  async function repairFailedMessage(
    message: BinanceWebSocketMessage,
    currentSocket: WebSocket
  ): Promise<void> {
    const result = await repair({
      symbol: message.s,
      interval: message.k.i,
      marketType,
      startTime: new Date(message.k.t),
      endTime: new Date(now())
    });

    if (result.remaining > 0) {
      currentSocket.terminate();
      throw new Error(
        `Live candle repair left ${result.remaining} candles missing`
      );
    }
  }

  async function processMessage(
    message: BinanceWebSocketMessage,
    currentSocket: WebSocket
  ): Promise<void> {
    try {
      await processCandle(message, marketType);
    } catch (error) {
      console.error("Failed to process live candle:", error);

      try {
        await repairFailedMessage(message, currentSocket);
      } catch (repairError) {
        console.error("Failed to repair live candle:", repairError);
        currentSocket.terminate();
        throw repairError;
      }
    }
  }

  async function processBufferedMessages(currentSocket: WebSocket) {
    while (messageBuffer.length > 0) {
      const message = messageBuffer.shift();

      if (!message) continue;

      await processMessage(message, currentSocket);
    }
  }

  async function startRecovery(
    currentConnectionId: number,
    currentSocket: WebSocket,
    outageStartTime: number | null,
    overflowStartTime: number | null,
    overflowVersion: number
  ): Promise<boolean> {
    recoveryInProgress = true;

    try {
      if (recoveryPromise) {
        await recoveryPromise;
      }

      if (!isCurrentConnection(currentConnectionId, currentSocket)) {
        return false;
      }

      console.log("Starting data recovery...");

      const recoveryStarts: number[] = [];

      if (outageStartTime !== null) {
        recoveryStarts.push(
          getReconnectRepairStartTime(outageStartTime, interval).getTime()
        );
      }

      if (overflowStartTime !== null) {
        recoveryStarts.push(overflowStartTime);
      }

      const recoveryStartTime = recoveryStarts.length > 0
        ? Math.min(...recoveryStarts)
        : null;

      const currentRecovery = (async () => {
        if (recoveryStartTime === null) {
          await recover({ symbol, interval, marketType });
          return;
        }

        const result = await repair({
          symbol,
          interval,
          marketType,
          startTime: new Date(recoveryStartTime),
          endTime: new Date(now())
        });

        if (result.remaining > 0) {
          throw new Error(
            `Reconnect repair left ${result.remaining} candles missing`
          );
        }
      })();

      recoveryPromise = currentRecovery;

      try {
        await currentRecovery;
      } finally {
        if (recoveryPromise === currentRecovery) {
          recoveryPromise = null;
        }
      }

      if (
        !isCurrentConnection(currentConnectionId, currentSocket) ||
        currentSocket.readyState !== WebSocket.OPEN
      ) {
        return false;
      }

      console.log("Recovery completed. Processing buffered messages...");

      await processBufferedMessages(currentSocket);

      if (
        !isCurrentConnection(currentConnectionId, currentSocket) ||
        currentSocket.readyState !== WebSocket.OPEN
      ) {
        return false;
      }

      recoveryInProgress = false;

      if (disconnectedAt === outageStartTime) {
        disconnectedAt = null;
      }

      if (bufferOverflowVersion === overflowVersion) {
        bufferOverflowStartTime = null;
      }

      console.log("Live candle processing resumed.");
      return true;
    } catch (error) {
      console.error("Data recovery failed:", error);

      if (
        currentConnectionId === connectionId &&
        currentSocket.readyState !== WebSocket.CLOSED
      ) {
        currentSocket.terminate();
      }

      return false;
    }
  }

  function connect() {
    if (!shouldReconnect) return;

    if (
      socket &&
      (socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    console.log("Connecting to Binance...");

    const currentSocket = createSocket(binanceWsUrl);
    socket = currentSocket;
    const currentConnectionId = ++connectionId;
    let isAlive = true;
    let connectionWasStable = false;
    let recoveryCompleted = false;
    let currentHeartbeatTimer: NodeJS.Timeout | null = null;
    let currentStableTimer: NodeJS.Timeout | null = null;

    function resetBackoffIfStable() {
      if (connectionWasStable && recoveryCompleted) {
        reconnectDelay = INITIAL_RECONNECT_DELAY;
      }
    }

    currentSocket.on("open", () => {
      if (!shouldReconnect || currentConnectionId !== connectionId) {
        currentSocket.close();
        return;
      }

      console.log("Connected to Binance!");

      const outageStartTime = disconnectedAt;
      const overflowStartTime = bufferOverflowStartTime;
      const overflowVersion = bufferOverflowVersion;

      currentStableTimer = setTimeout(() => {
        connectionWasStable = true;

        if (stableConnectionTimer === currentStableTimer) {
          stableConnectionTimer = null;
        }

        resetBackoffIfStable();
      }, STABLE_CONNECTION_DURATION);
      stableConnectionTimer = currentStableTimer;

      void startRecovery(
        currentConnectionId,
        currentSocket,
        outageStartTime,
        overflowStartTime,
        overflowVersion
      ).then((recoverySucceeded) => {
        if (
          recoverySucceeded &&
          isCurrentConnection(currentConnectionId, currentSocket)
        ) {
          recoveryCompleted = true;
          resetBackoffIfStable();
        }
      });

      currentHeartbeatTimer = setInterval(() => {
        if (currentSocket.readyState !== WebSocket.OPEN) {
          return;
        }

        if (!isAlive) {
          console.warn("Heartbeat failed. Terminating connection.");
          currentSocket.terminate();
          return;
        }

        isAlive = false;
        currentSocket.ping();
      }, HEARTBEAT_INTERVAL);
      heartbeatTimer = currentHeartbeatTimer;
    });

    currentSocket.on("pong", () => {
      isAlive = true;
    });

    currentSocket.on("message", (data) => {
      try {
        const message = JSON.parse(
          data.toString()
        ) as BinanceWebSocketMessage;

        if (message.e !== "kline") return;

        if (recoveryInProgress) {
          if (message.k.x) {
            if (messageBuffer.length < MAX_BUFFERED_MESSAGES) {
              messageBuffer.push(message);
            } else {
              bufferOverflowVersion++;
              bufferOverflowStartTime =
                bufferOverflowStartTime === null
                  ? message.k.t
                  : Math.min(bufferOverflowStartTime, message.k.t);
              console.warn(
                "Recovery buffer limit reached. Reconnecting to recover the missed range."
              );
              currentSocket.terminate();
            }
          }

          return;
        }

        if (message.k.x) {
          void processMessage(message, currentSocket).catch((error) => {
            console.error("Live candle recovery failed:", error);

            if (currentSocket.readyState !== WebSocket.CLOSED) {
              currentSocket.terminate();
            }
          });
        }
      } catch (error) {
        console.error("Invalid WebSocket message:", error);
      }
    });

    currentSocket.on("error", (error) => {
      console.error("WebSocket error:", error.message);

      if (currentSocket.readyState !== WebSocket.CLOSED) {
        currentSocket.terminate();
      }
    });

    currentSocket.on("close", (code, reason) => {
      if (currentConnectionId !== connectionId) return;

      console.log("WebSocket disconnected:", {
        code,
        reason: reason.toString()
      });

      if (socket === currentSocket) {
        socket = null;
      }

      if (currentHeartbeatTimer) {
        clearInterval(currentHeartbeatTimer);

        if (heartbeatTimer === currentHeartbeatTimer) {
          heartbeatTimer = null;
        }
      }

      if (currentStableTimer) {
        clearTimeout(currentStableTimer);

        if (stableConnectionTimer === currentStableTimer) {
          stableConnectionTimer = null;
        }
      }

      if (!shouldReconnect) return;

      if (disconnectedAt === null) {
        disconnectedAt = now();
      }

      const delay = getJitteredReconnectDelay(reconnectDelay, random());
      console.log(`Reconnecting in ${delay / 1000} seconds...`);

      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);

      reconnectDelay = Math.min(
        reconnectDelay * 2,
        MAX_RECONNECT_DELAY
      );
    });
  }

  connect();

  return {
    close() {
      shouldReconnect = false;

      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }

      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }

      if (stableConnectionTimer) {
        clearTimeout(stableConnectionTimer);
        stableConnectionTimer = null;
      }

      socket?.close();

      console.log("WebSocket shutdown requested.");
    }
  };
}
