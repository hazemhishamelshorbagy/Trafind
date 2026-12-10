import { expect, test } from "vitest";
import { getBotUsername, sendTestMessage, setEnvValues, waitForChat } from "../telegram-setup.js";

const TOKEN = "123:secret-token";

function telegram(...responses: Response[]) {
  const bodies: Record<string, unknown>[] = [];
  const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return responses.shift() ?? Response.json({ ok: true, result: [] });
  }) as typeof fetch;
  return { bodies, fetcher };
}

const updates = (...messages: [id: number, chat: number, text?: string][]) =>
  Response.json({
    ok: true,
    result: messages.map(([update_id, id, text]) => ({ update_id, message: { chat: { id }, text } })),
  });

test("accepts only the chat that sends the code", async () => {
  const { bodies, fetcher } = telegram(
    updates([10, 666, "hello"], [11, 667, "/start 999999"], [12, 668]),
    updates([13, 42, "/start 123456"]),
  );
  expect(await waitForChat(TOKEN, "123456", { fetch: fetcher })).toBe("42");
  expect(bodies.map(({ offset }) => offset)).toEqual([0, 13]);
});

test("gives up when the code never arrives", async () => {
  let clock = 0;
  const { fetcher } = telegram();
  await expect(
    waitForChat(TOKEN, "123456", { fetch: fetcher, now: () => (clock += 1000), timeoutMs: 5000 }),
  ).rejects.toThrow(/Run the command again/);
});

test("failures are reported without the token", async () => {
  const unreachable = (async () => {
    throw new TypeError(`fetch failed for /bot${TOKEN}`);
  }) as typeof fetch;
  for (const [fetcher, message] of [
    [unreachable, /could not be reached/],
    [telegram(new Response("", { status: 401 })).fetcher, /does not know this bot token/],
    [telegram(new Response("", { status: 409 })).fetcher, /status 409/],
  ] as const) {
    const error = await getBotUsername(TOKEN, fetcher).catch((reason: Error) => reason);
    expect(String(error)).toMatch(message);
    expect(String(error)).not.toContain("secret-token");
  }
  await expect(
    sendTestMessage(TOKEN, "42", "Hi", telegram(new Response("", { status: 403 })).fetcher),
  ).rejects.toThrow(/status 403/);
});

test("sets env values without touching other lines", () => {
  expect(setEnvValues("", { A: "1" })).toBe("A=1\n");
  expect(setEnvValues('X = "keep"\r\n# A=comment\r\nA=old\r\n\r\n', { A: "1", B: "2" })).toBe(
    'X = "keep"\r\n# A=comment\r\nA=1\r\nB=2\r\n',
  );
});
