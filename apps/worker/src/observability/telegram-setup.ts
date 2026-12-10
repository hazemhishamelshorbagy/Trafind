/**
 * What: Finds the Telegram chat that should receive alerts, and edits env files.
 * Why: The bot can only write to a chat that wrote to it first. Anyone can write to
 * a bot, so only the chat that sends the one-time code is accepted.
 *
 * Errors never contain a request URL, because the bot token is part of it.
 */
const API_ORIGIN = "https://api.telegram.org";
const LONG_POLL_SECONDS = 20;
const REQUEST_TIMEOUT_MS = 30_000;

type Fetcher = typeof fetch;

interface TelegramUpdate {
  update_id: number;
  message?: { text?: string; chat: { id: number } };
}

async function callTelegram<T>(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
  fetcher: Fetcher,
): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(`${API_ORIGIN}/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new Error("Telegram could not be reached. Check the internet connection.");
  }
  if (response.status === 401 || response.status === 404) {
    throw new Error("Telegram does not know this bot token. Copy it again from @BotFather.");
  }
  if (!response.ok) {
    throw new Error(`Telegram refused ${method} (status ${response.status}).`);
  }
  return ((await response.json()) as { result: T }).result;
}

export async function getBotUsername(botToken: string, fetcher: Fetcher = fetch): Promise<string> {
  return (await callTelegram<{ username: string }>(botToken, "getMe", {}, fetcher)).username;
}

/** Waits until a chat sends `code` to the bot, and returns that chat's id. */
export async function waitForChat(
  botToken: string,
  code: string,
  { fetch: fetcher = fetch, now = Date.now, timeoutMs = 5 * 60_000 }: {
    fetch?: Fetcher;
    now?: () => number;
    timeoutMs?: number;
  } = {},
): Promise<string> {
  const deadline = now() + timeoutMs;
  let offset = 0;

  while (now() < deadline) {
    const updates = await callTelegram<TelegramUpdate[]>(
      botToken,
      "getUpdates",
      { offset, timeout: LONG_POLL_SECONDS, allowed_updates: ["message"] },
      fetcher,
    );
    for (const { update_id, message } of updates) {
      offset = update_id + 1;
      if (message?.text?.trim().split(/\s+/).includes(code)) {
        return String(message.chat.id);
      }
    }
  }

  throw new Error("No message with the code arrived. Run the command again.");
}

/** Sends one message and, unlike the alerter, throws if it was not delivered. */
export async function sendTestMessage(
  botToken: string,
  chatId: string,
  text: string,
  fetcher: Fetcher = fetch,
): Promise<void> {
  await callTelegram(botToken, "sendMessage", { chat_id: chatId, text }, fetcher);
}

/** Sets variables in the text of an env file and keeps every other line. */
export function setEnvValues(content: string, values: Record<string, string>): string {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content
    .split(/\r?\n/)
    .filter((line) => !Object.keys(values).some((key) => line.split("=")[0].trim() === key));
  while (lines.at(-1) === "") {
    lines.pop();
  }
  return [...lines, ...Object.entries(values).map(([key, value]) => `${key}=${value}`), ""].join(newline);
}
