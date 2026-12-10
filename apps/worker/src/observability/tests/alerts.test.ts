import { describe, expect, test } from "vitest";
import { createAlerter, formatAlertText, readAlertTarget, type Alert } from "../alerts.js";
import { createLogger, type LogLevel } from "../logger.js";

function setup(target: Parameters<typeof createAlerter>[0]["target"], response = new Response("ok")) {
  const requests: { url: string; body: unknown }[] = [];
  const logs: { level: LogLevel; line: string }[] = [];
  let clock = 0;
  const alerter = createAlerter({
    target,
    logger: createLogger({ format: "json", write: (level, line) => logs.push({ level, line }) }),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return response.clone();
    }) as typeof fetch,
    now: () => clock,
    dedupeWindowMs: 1000,
  });
  return { alerter, requests, logs, advance: (ms: number) => (clock += ms) };
}

const lockAlert: Alert = {
  key: "risk-lock:acct-1",
  severity: "critical",
  title: "Paper account hit max drawdown",
  details: { account: "acct-1", equity: 899.5 },
};

describe("alerter", () => {
  test("posts Telegram messages to the bot API", async () => {
    const { alerter, requests } = setup({ kind: "telegram", botToken: "123:abc", chatId: "42" });
    await alerter.send(lockAlert);

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(requests[0].body).toMatchObject({ chat_id: "42" });
    expect((requests[0].body as { text: string }).text).toContain("Paper account hit max drawdown");
  });

  test("uses each webhook's payload shape", async () => {
    for (const [kind, field] of [["discord", "content"], ["slack", "text"], ["generic", "title"]] as const) {
      const { alerter, requests } = setup({ kind, url: "https://hooks.example.test/x" });
      await alerter.send(lockAlert);
      expect(requests[0].body).toHaveProperty(field);
    }
  });

  test("suppresses the same key inside the window, then sends again", async () => {
    const { alerter, requests, advance } = setup({ kind: "slack", url: "https://hooks.example.test/x" });
    await alerter.send(lockAlert);
    await alerter.send(lockAlert);
    await alerter.send({ ...lockAlert, key: "other" });
    expect(requests).toHaveLength(2);
    advance(1000);
    await alerter.send(lockAlert);
    expect(requests).toHaveLength(3);
  });

  test("always logs, and only logs when no target is configured", async () => {
    const { alerter, requests, logs } = setup(undefined);
    expect(alerter.enabled).toBe(false);
    await alerter.send(lockAlert);
    expect(requests).toHaveLength(0);
    expect(logs).toHaveLength(1);
    expect(logs[0].level).toBe("error");
  });

  test("never throws or leaks the URL when delivery fails", async () => {
    const logs: string[] = [];
    const alerter = createAlerter({
      target: { kind: "telegram", botToken: "123:secret-token", chatId: "42" },
      logger: createLogger({ format: "json", write: (_level, line) => logs.push(line) }),
      fetch: (async () => {
        throw new TypeError("fetch failed for https://api.telegram.org/bot123:secret-token");
      }) as typeof fetch,
    });

    await expect(alerter.send(lockAlert)).resolves.toBe(false);
    expect(logs.join("\n")).not.toContain("secret-token");
    expect(logs.some((line) => line.includes("Alert delivery failed"))).toBe(true);
  });

  test("reports non-2xx responses without throwing", async () => {
    const { alerter, logs } = setup(
      { kind: "discord", url: "https://hooks.example.test/x" },
      new Response("nope", { status: 429 }),
    );
    await alerter.send(lockAlert);
    expect(logs.some((entry) => entry.line.includes('"status":429'))).toBe(true);
  });

  test("says whether it was delivered, and lets an undelivered alert be sent again", async () => {
    let status = 500;
    const alerter = createAlerter({
      target: { kind: "slack", url: "https://hooks.example.test/x" },
      logger: createLogger({ format: "json", write: () => undefined }),
      fetch: (async () => new Response("", { status })) as typeof fetch,
    });
    expect(await alerter.send(lockAlert)).toBe(false);
    status = 200;
    expect(await alerter.send(lockAlert)).toBe(true);
    expect(await alerter.send(lockAlert)).toBe(false);
  });

  test("sends a ready message as it is", () => {
    expect(formatAlertText({ ...lockAlert, message: "line 1\nline 2" })).toBe("line 1\nline 2");
  });

  test("formats details and caps message length", () => {
    const text = formatAlertText({ ...lockAlert, details: { note: "x".repeat(5000) } });
    expect(text.startsWith("🚨 [CRITICAL] Paper account hit max drawdown")).toBe(true);
    expect(text.length).toBeLessThanOrEqual(1900);
  });
});

describe("readAlertTarget", () => {
  test("is disabled when nothing is configured", () => {
    expect(readAlertTarget({})).toBeUndefined();
  });

  test("reads Telegram and webhook targets", () => {
    expect(readAlertTarget({ ALERT_TELEGRAM_BOT_TOKEN: "123:abc_DEF-1", ALERT_TELEGRAM_CHAT_ID: "-100" })).toEqual({
      kind: "telegram",
      botToken: "123:abc_DEF-1",
      chatId: "-100",
    });
    expect(readAlertTarget({ ALERT_WEBHOOK_URL: "https://discord.example.test/api/webhooks/1", ALERT_WEBHOOK_KIND: "discord" })).toEqual({
      kind: "discord",
      url: "https://discord.example.test/api/webhooks/1",
    });
    expect(readAlertTarget({ ALERT_WEBHOOK_URL: "https://ops.example.test/hook" })?.kind).toBe("generic");
  });

  test("fails fast on misconfiguration", () => {
    expect(() => readAlertTarget({ ALERT_TELEGRAM_BOT_TOKEN: "123:abc" })).toThrow(/set together/);
    expect(() => readAlertTarget({ ALERT_TELEGRAM_BOT_TOKEN: "bad", ALERT_TELEGRAM_CHAT_ID: "1" })).toThrow(/valid bot token/);
    expect(() => readAlertTarget({ ALERT_WEBHOOK_URL: "http://plain.example.test" })).toThrow(/https/);
    expect(() => readAlertTarget({ ALERT_WEBHOOK_URL: "not a url" })).toThrow(/valid URL/);
    expect(() =>
      readAlertTarget({ ALERT_WEBHOOK_URL: "https://x.example.test", ALERT_WEBHOOK_KIND: "teams" }),
    ).toThrow(/discord, slack, or generic/);
  });
});
