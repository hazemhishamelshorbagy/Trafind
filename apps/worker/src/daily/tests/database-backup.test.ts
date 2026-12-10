import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { backUpDatabase, findLatestBackup, readBackupConfig, toPostgresEnv, type RunTool } from "../database-backup.js";

const GOOD_LIST = "4001; 0 16390 TABLE DATA public paper_accounts postgres";
const now = new Date(2026, 11, 20, 8);
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "trafind-backup-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const config = () => ({ directory, pgDump: "pg_dump", databaseUrl: "postgresql://u:p%40ss@localhost:5433/trafind?schema=public" });

function fakeTools(list = GOOD_LIST) {
  const calls: { command: string; args: string[]; env: Record<string, string> }[] = [];
  const run: RunTool = async (command, args, env) => {
    calls.push({ command, args, env });
    if (command === "pg_dump") {
      await writeFile(args[args.indexOf("--file") + 1], "dump");
      return "";
    }
    return list;
  };
  return { calls, run };
}

describe("backUpDatabase", () => {
  test("saves one checked backup a day and keeps the password out of the arguments", async () => {
    const { calls, run } = fakeTools();
    expect(await backUpDatabase(config(), { now, run })).toMatchObject({ file: "trafind-2026-12-20.dump", bytes: 4 });
    expect(calls.map(({ command }) => command)).toEqual(["pg_dump", "pg_restore"]);
    expect(calls[0].env).toMatchObject({ PGPASSWORD: "p@ss", PGPORT: "5433", PGDATABASE: "trafind" });
    expect(JSON.stringify(calls.map(({ args }) => args))).not.toMatch(/p@ss|p%40ss/);

    expect(await backUpDatabase(config(), { now, run })).toBeUndefined();
    expect(calls).toHaveLength(2);
  });

  test("keeps the newest 14 and never touches other files", async () => {
    const other = ["trafind-before-news-2026-12-09-22-11.dump", "notes.txt"];
    for (let day = 1; day <= 16; day++) {
      await writeFile(join(directory, `trafind-2026-12-${String(day).padStart(2, "0")}.dump`), "x");
    }
    for (const name of other) await writeFile(join(directory, name), "x");
    await backUpDatabase(config(), { now, run: fakeTools().run });

    const files = await readdir(directory);
    expect(files).toEqual(expect.arrayContaining([...other, "trafind-2026-12-04.dump", "trafind-2026-12-20.dump"]));
    expect(files).not.toContain("trafind-2026-12-03.dump");
    expect(files).toHaveLength(14 + other.length);
  });

  test("a bad dump is removed and older backups stay", async () => {
    await writeFile(join(directory, "trafind-2026-12-19.dump"), "old");
    await writeFile(join(directory, "trafind-2026-12-18.dump.partial"), "cut off");
    await expect(backUpDatabase(config(), { now, run: fakeTools("nothing").run })).rejects.toThrow(/paper accounts/);
    expect(await readdir(directory)).toEqual(["trafind-2026-12-19.dump"]);
    expect((await findLatestBackup(directory))?.file).toBe("trafind-2026-12-19.dump");
  });

  test("reports a missing program", async () => {
    await expect(backUpDatabase({ ...config(), pgDump: join(directory, "pg_dump") }, { now })).rejects.toThrow(/ENOENT/);
  });
});

test("settings: off by default, and connection details come from DATABASE_URL", () => {
  expect(readBackupConfig({ DATABASE_URL: "x" })).toBeUndefined();
  expect(() => readBackupConfig({ BACKUP_DIR: "x" })).toThrow(/DATABASE_URL/);
  expect(readBackupConfig({ BACKUP_DIR: "x", DATABASE_URL: "y" })?.pgDump).toBe("pg_dump");
  expect(toPostgresEnv("postgresql://u:p@[::1]/d?sslmode=require")).toMatchObject({ PGHOST: "::1", PGPORT: "5432", PGSSLMODE: "require" });
});
