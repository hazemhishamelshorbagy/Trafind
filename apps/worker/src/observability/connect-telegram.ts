/**
 * What: Connects alerts to the user's Telegram: `pnpm telegram`.
 * Why: Finding a chat id by hand is error-prone, and the bot token should go
 * straight into the private settings file without being shown.
 */
import { randomInt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { WORKER_ENV_PATH } from "../config/load-env.js";
import { readAlertTarget } from "./alerts.js";
import { getBotUsername, sendTestMessage, setEnvValues, waitForChat } from "./telegram-setup.js";

/** Reads one pasted line without showing it. */
function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    throw new Error("Run this command in a terminal window.");
  }
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (settle: () => void) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      settle();
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === "\u0003") {
          return finish(() => reject(new Error("Cancelled. Nothing was changed.")));
        }
        if (character === "\r" || character === "\n") {
          return finish(() => resolve(value));
        }
        value = character === "\u007f" || character === "\b" ? value.slice(0, -1) : value + character;
      }
    };
    stdin.on("data", onData);
  });
}

try {
  console.log("1. In Telegram, open @BotFather, send /newbot, and follow its questions.");
  console.log("2. Copy the token it gives you. Never share it.\n");
  // Some terminals wrap pasted text in invisible markers.
  const botToken = (await askHidden("Paste the token here (it stays hidden) and press Enter: "))
    .replace(/\u001b\[20[01]~/g, "")
    .trim();
  // Checks the token's form before it is used in a request.
  readAlertTarget({ ALERT_TELEGRAM_BOT_TOKEN: botToken || "missing", ALERT_TELEGRAM_CHAT_ID: "0" });

  const username = await getBotUsername(botToken);
  const code = String(randomInt(100_000, 1_000_000));
  console.log(`\nFound your bot: @${username}`);
  console.log(`3. Open https://t.me/${username}?start=${code} and press Start,`);
  console.log(`   or send this code to the bot: ${code}\n`);
  console.log("Waiting for your message (up to 5 minutes)...");

  const chatId = await waitForChat(botToken, code);
  await sendTestMessage(botToken, chatId, "✅ Trafind is connected. Practice trades and problems will be reported here.");

  const content = existsSync(WORKER_ENV_PATH) ? readFileSync(WORKER_ENV_PATH, "utf8") : "";
  writeFileSync(
    WORKER_ENV_PATH,
    setEnvValues(content, { ALERT_TELEGRAM_BOT_TOKEN: botToken, ALERT_TELEGRAM_CHAT_ID: chatId }),
  );
  console.log("\nConnected. Check Telegram for a test message, then restart Trafind.");
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : "Something went wrong."}`);
  process.exitCode = 1;
}
