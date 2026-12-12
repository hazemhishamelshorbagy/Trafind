/**
 * What: Tests that delivered messages are recorded, and that recording never breaks an alert.
 * Why: The exposure audit needs every message the user saw; alerts must still never throw.
 */
import { describe, expect, test } from "vitest";
import { createAlerter, type DeliveredAlert } from "../alerts.js";
import { createLogger } from "../logger.js";
import { mentionedSymbols, recordSentMessages } from "../sent-messages.js";

const SYMBOLS = ["SOLUSDT", "BTCUSDT", "ETHUSDT"];

function alerterWith(onDelivered: (delivered: DeliveredAlert) => Promise<void>, ok = true) {
  const logs: string[] = [];
  const alerter = createAlerter({
    target: { kind: "telegram", botToken: "123:abc", chatId: "42" },
    logger: createLogger({ format: "json", write: (_level, line) => logs.push(line) }),
    fetch: (async () => new Response("", { status: ok ? 200 : 500 })) as typeof fetch,
    onDelivered,
  });
  return { alerter, logs };
}

describe("mentionedSymbols", () => {
  test("finds full symbols and coin names as whole words", () => {
    expect(mentionedSymbols("SOL rose 3%; BTCUSDT fell", SYMBOLS)).toEqual(["SOLUSDT", "BTCUSDT"]);
    expect(mentionedSymbols("eth is flat", SYMBOLS)).toEqual(["ETHUSDT"]);
  });

  test("does not match a coin name inside another word", () => {
    expect(mentionedSymbols("SOLAR and METHOD", SYMBOLS)).toEqual([]);
  });
});

describe("recording delivered messages", () => {
  test("stores the delivered text with the symbols it names", async () => {
    const saved: unknown[] = [];
    const { alerter } = alerterWith(recordSentMessages(() => SYMBOLS, async (record) => void saved.push(record)));
    await alerter.send({ key: "daily-report:2026-12-12", severity: "info", title: "", message: "SOL up, BTC flat" });
    expect(saved).toEqual([
      {
        key: "daily-report:2026-12-12",
        severity: "info",
        channel: "telegram",
        text: "SOL up, BTC flat",
        symbols: ["SOLUSDT", "BTCUSDT"],
      },
    ]);
  });

  test("records nothing when delivery fails", async () => {
    const saved: unknown[] = [];
    const { alerter } = alerterWith(async (record) => void saved.push(record), false);
    expect(await alerter.send({ key: "k", severity: "info", title: "t" })).toBe(false);
    expect(saved).toEqual([]);
  });

  test("a failed save is logged and the alert still counts as delivered", async () => {
    const { alerter, logs } = alerterWith(async () => {
      throw new Error("database down");
    });
    expect(await alerter.send({ key: "k", severity: "info", title: "t" })).toBe(true);
    expect(logs.some((line) => line.includes("Delivered alert not recorded"))).toBe(true);
  });
});
