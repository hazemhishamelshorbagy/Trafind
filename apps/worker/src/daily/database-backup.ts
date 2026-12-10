/**
 * What: Saves the whole database to one file a day with pg_dump, and keeps the
 * newest ones.
 * Why: Paper accounts and their trades exist nowhere else and cannot be downloaded
 * again. A dump reads one consistent moment without stopping trading.
 */
import { spawn } from "node:child_process";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { toLocalDate } from "./local-date.js";

const KEPT_BACKUPS = 14;
const BACKUP_NAME = /^trafind-\d{4}-\d{2}-\d{2}\.dump$/;
const PARTIAL_NAME = /^trafind-\d{4}-\d{2}-\d{2}\.dump\.partial$/;
/** A dump without this table's rows is not worth keeping. */
const REQUIRED_CONTENT = /TABLE DATA public paper_accounts /;

export interface BackupConfig {
  directory: string;
  pgDump: string;
  databaseUrl: string;
}

export interface StoredBackup {
  file: string;
  bytes: number;
  savedAt: Date;
}

export type RunTool = (
  command: string,
  args: string[],
  env: Record<string, string>,
  signal?: AbortSignal,
) => Promise<string>;

/** BACKUP_DIR turns backups on. PG_DUMP_PATH is needed when pg_dump is not on PATH. */
export function readBackupConfig(
  env: Readonly<Record<string, string | undefined>>,
): BackupConfig | undefined {
  const directory = env.BACKUP_DIR?.trim();
  if (!directory) {
    return undefined;
  }
  if (!env.DATABASE_URL) {
    throw new Error("BACKUP_DIR needs DATABASE_URL");
  }
  return { directory, pgDump: env.PG_DUMP_PATH?.trim() || "pg_dump", databaseUrl: env.DATABASE_URL };
}

/** As variables, because other programs can read a process's arguments. */
export function toPostgresEnv(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  const sslMode = url.searchParams.get("sslmode");
  return {
    PGHOST: url.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(sslMode ? { PGSSLMODE: sslMode } : {}),
  };
}

const runTool: RunTool = (command, args, env, signal) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      signal,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(output)
        : reject(new Error(`${basename(command)} failed (${code}): ${errors.trim().slice(0, 300)}`)),
    );
  });

async function listBackups(directory: string): Promise<string[]> {
  return (await readdir(directory)).filter((name) => BACKUP_NAME.test(name)).sort();
}

export async function findLatestBackup(directory: string): Promise<StoredBackup | undefined> {
  const file = (await listBackups(directory).catch(() => [])).at(-1);
  if (!file) {
    return undefined;
  }
  const { size, mtime } = await stat(join(directory, file));
  return { file, bytes: size, savedAt: mtime };
}

/** Saves today's backup unless it exists. Older ones are removed only after a good one. */
export async function backUpDatabase(
  { directory, pgDump, databaseUrl }: BackupConfig,
  { now = new Date(), run = runTool, signal }: { now?: Date; run?: RunTool; signal?: AbortSignal } = {},
): Promise<StoredBackup | undefined> {
  const file = `trafind-${toLocalDate(now)}.dump`;
  await mkdir(directory, { recursive: true });
  if ((await listBackups(directory)).includes(file)) {
    return undefined;
  }

  const partial = join(directory, `${file}.partial`);
  // Left behind when the computer was turned off during a backup.
  for (const name of await readdir(directory)) {
    if (PARTIAL_NAME.test(name)) {
      await rm(join(directory, name), { force: true });
    }
  }

  try {
    await run(
      pgDump,
      ["--format=custom", "--no-password", "--file", partial],
      toPostgresEnv(databaseUrl),
      signal,
    );
    // pg_restore is installed next to pg_dump.
    const folder = dirname(pgDump);
    const pgRestore = basename(pgDump).replace("pg_dump", "pg_restore");
    const content = await run(folder === "." ? pgRestore : join(folder, pgRestore), ["--list", partial], {}, signal);
    if (!REQUIRED_CONTENT.test(content)) {
      throw new Error("The backup does not contain the paper accounts");
    }
    await rename(partial, join(directory, file));
  } catch (error) {
    await rm(partial, { force: true }).catch(() => undefined);
    throw error;
  }

  for (const old of (await listBackups(directory)).slice(0, -KEPT_BACKUPS)) {
    await rm(join(directory, old), { force: true });
  }
  return findLatestBackup(directory);
}
